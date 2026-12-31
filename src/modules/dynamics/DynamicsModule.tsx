import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Database,
  FileEdit,
  FileText,
  FolderOpen,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
  Sigma,
  Sun,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import { DynamicsCalcBookModal } from './components/DynamicsCalcBookModal';
import { DynamicsMatrixDerivationView } from './components/DynamicsMatrixDerivationView';
import { DynamicsParameterPanel } from './components/DynamicsParameterPanel';
import { DynamicsSpectrumRsaView } from './components/DynamicsSpectrumRsaView';
import { ShearBuildingCanvas } from './components/ShearBuildingCanvas';
import { DEFAULT_DYNAMICS_MODEL } from './data/dynamicsPresets';
import { G_ACCEL, runDynamicsAnalysis } from './engine/dynamicsSolver';
import {
  createDynamicsRecordId,
  deleteDynamicsRecord,
  listDynamicsRecords,
  loadDynamicsDraft,
  saveDynamicsDraft,
  saveDynamicsRecord,
} from './storage/dynamicsStorage';
import { resolveDynamicsProjectName } from './utils/dynamicsCalcBook';
import type { SavedDynamicsRecord, ShearBuildingModel } from './types/dynamics';

type DynamicsActiveTab = 'animation' | 'matrices' | 'spectrum' | 'saved';

export interface DynamicsModuleProps {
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
  onRecordsChanged?: (records: SavedDynamicsRecord[]) => void;
}

export const DynamicsModule: React.FC<DynamicsModuleProps> = ({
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
  const [activeTab, setActiveTab] = useState<DynamicsActiveTab>('animation');
  const [activeModeIndex, setActiveModeIndex] = useState<number>(0);

  const [model, setModel] = useState<ShearBuildingModel>(() => {
    const draft = loadDynamicsDraft();
    return draft?.model ?? DEFAULT_DYNAMICS_MODEL;
  });

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadDynamicsDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadDynamicsDraft();
    return draft?.activeRecordName ?? '';
  });

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [savedRecords, setSavedRecords] = useState<SavedDynamicsRecord[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [calcBookOpen, setCalcBookOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');

  // Auto-save draft
  useEffect(() => {
    saveDynamicsDraft({
      model,
      activeRecordId,
      activeRecordName,
      updatedAt: Date.now(),
    });
  }, [model, activeRecordId, activeRecordName]);

  // Load saved records & handle Portal deep-link
  useEffect(() => {
    let cancelled = false;
    listDynamicsRecords()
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
            setActiveTab('animation');
            setActiveModeIndex(0);
            showToast(`已載入結構動力專案「${target.name}」`);
          }
          onConsumeInitialRecord?.();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialRecordId, onConsumeInitialRecord, onRecordsChanged, showToast]);

  const { result, error } = useMemo(() => runDynamicsAnalysis(model), [model]);

  useEffect(() => {
    if (result && activeModeIndex >= result.modes.length) {
      setActiveModeIndex(0);
    }
  }, [result, activeModeIndex]);

  const resolvedProjectName = useMemo(
    () => resolveDynamicsProjectName(model, result, activeRecordName),
    [model, result, activeRecordName]
  );

  const handleModelChange = (updater: (prev: ShearBuildingModel) => ShearBuildingModel) => {
    setModel((prev) => updater(prev));
  };

  const handleChangeProjectName = (nextName: string) => {
    setModel((prev) => ({ ...prev, title: nextName }));
    if (activeRecordName) {
      setActiveRecordName(nextName);
    }
  };

  const handleClearActiveRecord = () => {
    setActiveRecordId(null);
    setActiveRecordName('');
  };

  const handleLoadPreset = (presetModel: ShearBuildingModel, presetName: string) => {
    setModel(presetModel);
    setActiveRecordId(null);
    setActiveRecordName('');
    setActiveModeIndex(0);
    showToast(`已載入範例「${presetName}」`);
  };

  const handleResetDefaults = () => {
    setModel(DEFAULT_DYNAMICS_MODEL);
    setActiveRecordId(null);
    setActiveRecordName('');
    setActiveModeIndex(0);
    showToast('已重設為預設 3F 均勻剪力屋架');
  };

  const openSaveModal = () => {
    const existing = savedRecords.find((r) => r.id === activeRecordId);
    setDraftName(resolvedProjectName || '剪力屋架動力分析');
    setDraftNotes(existing?.notes ?? model.description ?? '');
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async (asNew: boolean) => {
    const name = draftName.trim() || resolvedProjectName || '剪力屋架動力分析';
    const now = Date.now();
    const existing =
      !asNew && activeRecordId ? savedRecords.find((r) => r.id === activeRecordId) : undefined;
    const id = existing ? existing.id : createDynamicsRecordId();
    const syncedModel: ShearBuildingModel = { ...model, title: name };

    const record: SavedDynamicsRecord = {
      id,
      name,
      notes: draftNotes.trim() || undefined,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      model: syncedModel,
      summary: {
        storyCount: syncedModel.stories.length,
        t1Sec: result?.modes[0]?.periodSec ?? 0,
        vCqcKN: result?.spectrum.VdynScaledCqcKN ?? 0,
        locationLabel:
          result?.spectrum.locationLabel ||
          `${syncedModel.spectrumConfig.city}${syncedModel.spectrumConfig.district}`,
        unitSystem: syncedModel.unitSystem,
      },
    };

    await saveDynamicsRecord(record);
    const updated = await listDynamicsRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    setModel(syncedModel);
    setActiveRecordId(id);
    setActiveRecordName(name);
    setSaveModalOpen(false);
    void logUsageEvent({
      action: 'save_record',
      moduleId: 'dynamics',
      detail: `${existing ? '更新' : '儲存'}結構動力專案「${name}」`,
    });
    showToast(existing ? `已更新專案「${name}」` : `已儲存專案「${name}」`);
  };

  const handleLoadRecord = (rec: SavedDynamicsRecord) => {
    setModel(rec.model);
    setActiveRecordId(rec.id);
    setActiveRecordName(rec.name);
    setActiveModeIndex(0);
    setActiveTab('animation');
    showToast(`已載入專案「${rec.name}」`);
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteDynamicsRecord(id);
    const updated = await listDynamicsRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    showToast('已刪除結構動力專案');
  };

  const handleAnimateMode = (idx: number) => {
    setActiveModeIndex(idx);
    setActiveTab('animation');
  };

  const isTf = model.unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const fScale = isTf ? 1 / G_ACCEL : 1;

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
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">主頁</span>
            </button>
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white dark:bg-sky-500">
              <Waves className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-bold tracking-tight text-slate-950 sm:text-base dark:text-white whitespace-nowrap">
              結構動力學與振態反應譜
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="hidden shrink-0 font-mono text-xs font-semibold text-slate-500 underline-offset-4 transition-colors hover:text-blue-700 hover:underline sm:inline dark:text-slate-400 dark:hover:text-sky-300 whitespace-nowrap cursor-pointer"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Navigation Tabs */}
          <nav className="hidden items-center gap-6 text-sm font-medium md:flex">
            {(
              [
                { id: 'animation', label: '振形動畫與圖表' },
                { id: 'matrices', label: '矩陣與特徵值詳解' },
                { id: 'spectrum', label: '反應譜 SRSS / CQC' },
                { id: 'saved', label: `已儲存專案（${savedRecords.length}）` },
              ] as Array<{ id: DynamicsActiveTab; label: string }>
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
      <main
        className={`${calcBookOpen ? 'no-print ' : ''}mx-auto max-w-[1440px] px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] sm:px-6 md:pb-8`}
      >
        {/* Workspace Utility Strip */}
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {resolvedProjectName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {model.stories.length} 層剪力屋架（{model.stories.length} 自由度）
            </span>
            {model.sourceLink && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-blue-700 dark:text-sky-400">
                  來源：
                  {model.sourceLink.fromModule === '01'
                    ? `01 耐震譜（${model.sourceLink.sourceName}）`
                    : model.sourceLink.fromModule === '03'
                      ? `03 平面剛架（${model.sourceLink.sourceName}）`
                      : model.sourceLink.sourceName}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCalcBookOpen(true)}
              disabled={!result}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950 whitespace-nowrap cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>完整計算書</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重設屋架</span>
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

        {/* Main Content */}
        {activeTab === 'saved' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  已儲存之結構動力學與反應譜專案
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  儲存多層剪力屋架質量、勁度與台灣反應譜參數於本機瀏覽器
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
                  尚未儲存任何結構動力分析專案
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  完成剪力屋架 [M]、[K] 建模或串聯 01／03 模組後，點擊右上角「儲存專案」即可保存。
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">專案名稱</th>
                      <th className="px-3 py-3 font-semibold">工址震區</th>
                      <th className="px-3 py-3 text-right font-semibold">樓層數</th>
                      <th className="px-3 py-3 text-right font-semibold">基本週期 T1</th>
                      <th className="px-3 py-3 text-right font-semibold">設計 CQC 剪力</th>
                      <th className="hidden px-3 py-3 text-right font-semibold md:table-cell">
                        更新日期
                      </th>
                      <th className="px-4 py-3 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {savedRecords.map((rec) => {
                      const recIsTf = rec.summary.unitSystem === 'tf-m';
                      const vDisp = recIsTf
                        ? `${(rec.summary.vCqcKN / G_ACCEL).toFixed(1)} tf`
                        : `${rec.summary.vCqcKN.toFixed(1)} kN`;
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
                            {rec.summary.storyCount}F
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {rec.summary.t1Sec.toFixed(3)} s
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-blue-700 dark:text-sky-400">
                            {vDisp}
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
            <aside className="no-print">
              <DynamicsParameterPanel
                model={model}
                projectName={resolvedProjectName}
                totalModes={model.stories.length}
                cumMassPctIncluded={result?.cumMassPctIncluded ?? 0}
                onChangeModel={handleModelChange}
                onChangeProjectName={handleChangeProjectName}
                onClearActiveRecord={handleClearActiveRecord}
                onLoadPreset={handleLoadPreset}
                onToast={showToast}
              />
            </aside>

            <section className="min-w-0 space-y-4">
              {/* Top 4-Card KPI Strip */}
              {result && (
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      第一自然週期 T1 / f1
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                        {result.modes[0].periodSec.toFixed(3)} s
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {result.modes[0].freqHz.toFixed(2)} Hz
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      ω1 = {result.modes[0].omega.toFixed(2)} rad/s · M1*eff ={' '}
                      {result.modes[0].effectiveMassPct.toFixed(1)}%
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      §3.3 設計動力基底剪力 (CQC / SRSS)
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold tabular-nums text-blue-700 dark:text-sky-400">
                      {(result.spectrum.VdynScaledCqcKN * fScale).toFixed(1)} /{' '}
                      {(result.spectrum.VdynScaledSrssKN * fScale).toFixed(1)}{' '}
                      <span className="text-xs font-semibold">{fUnit}</span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      01 靜力 Vd = {(result.spectrum.VstaticKN * fScale).toFixed(2)} {fUnit} (
                      {result.spectrum.scaleFactorCqc.toFixed(2)}×)
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      最大層間變位角 (§2.15 · 限值 5.0‰)
                    </div>
                    <div
                      className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                        result.maxDriftCqc <= 0.005
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {(result.maxDriftCqc * 1000).toFixed(2)} ‰
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {result.maxDriftCqc <= 0.005
                        ? `● 符合限值（檢核標定 ${result.spectrum.driftScaleFactorCqc.toFixed(2)}×）`
                        : `✖ 超過 0.005（檢核標定 ${result.spectrum.driftScaleFactorCqc.toFixed(2)}×）`}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      納入振態累計有效質量
                    </div>
                    <div
                      className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                        result.passes90PctRule
                          ? 'text-slate-950 dark:text-white'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {result.cumMassPctIncluded.toFixed(1)}%
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      前 {result.includedModesCount} / {result.storyCount} 階{' '}
                      {result.passes90PctRule ? '● 達 90% 規範' : '· 未達 90%'}
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <div>
                    <div className="font-bold">剪力屋架動力模型無法求解</div>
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

              {result && (
                <>
                  {activeTab === 'animation' && (
                    <div className="space-y-4">
                      <ShearBuildingCanvas
                        result={result}
                        unitSystem={model.unitSystem}
                        activeModeIndex={activeModeIndex}
                        onChangeActiveModeIndex={setActiveModeIndex}
                        combinationMethod={model.spectrumConfig.combinationMethod}
                        isDark={isDark}
                      />
                      <DynamicsSpectrumRsaView
                        result={result}
                        unitSystem={model.unitSystem}
                        activeModeIndex={activeModeIndex}
                        onAnimateMode={handleAnimateMode}
                      />
                    </div>
                  )}

                  {activeTab === 'matrices' && (
                    <DynamicsMatrixDerivationView
                      result={result}
                      unitSystem={model.unitSystem}
                    />
                  )}

                  {activeTab === 'spectrum' && (
                    <DynamicsSpectrumRsaView
                      result={result}
                      unitSystem={model.unitSystem}
                      activeModeIndex={activeModeIndex}
                      onAnimateMode={handleAnimateMode}
                    />
                  )}
                </>
              )}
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
              { id: 'animation', label: '振形動畫', Icon: Waves },
              { id: 'matrices', label: '矩陣詳解', Icon: Sigma },
              { id: 'spectrum', label: '反應譜', Icon: Activity },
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
          aria-labelledby="dynamics-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Waves className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3
                  id="dynamics-save-modal-title"
                  className="text-sm font-bold text-slate-950 dark:text-white"
                >
                  儲存結構動力學專案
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
                  placeholder="例如：5F 軟弱底層剪力屋架 CQC 分析"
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
                  placeholder="例如：串聯 01 號模組台北信義反應譜，比較 SRSS 與 CQC 層剪力"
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
      {/* Full Calculation Book Viewer Modal */}
      {result && (
        <DynamicsCalcBookModal
          open={calcBookOpen}
          model={model}
          result={result}
          activeRecordName={activeRecordName}
          onClose={() => setCalcBookOpen(false)}
          onToast={showToast}
        />
      )}
    </>
  );
};
