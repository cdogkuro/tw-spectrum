import React, { useEffect, useMemo, useState } from 'react';
import type { MaterialApplyPayload } from '../../data/engineeringMaterialsCatalog';
import {
  ArrowLeft,
  BookOpen,
  Columns3,
  Database,
  FileDown,
  FileEdit,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import { ShearWallDeepBeamView } from './components/ShearWallDeepBeamView';
import { ShearWallTheoryGuideView } from './components/ShearWallTheoryGuideView';
import {
  DEEP_BEAM_PRESETS,
  SHEAR_WALL_PRESETS,
  analyzeDeepBeam,
  analyzeShearWallSystem,
} from './engine/shearWallDeepBeamSolver';
import {
  createShearWallRecordId,
  deleteShearWallRecord,
  listShearWallRecords,
  loadShearWallDraft,
  saveShearWallDraft,
  saveShearWallRecord,
} from './storage/shearwallStorage';
import type {
  SavedShearWallRecord,
  ShearWallDeepBeamModel,
} from './types/shearwall';
import {
  exportShearWallPdfReport,
  exportShearWallWordReport,
} from './utils/shearwallReportExport';

type ShearWallActiveTab = 'shear_wall' | 'deep_beam' | 'theory' | 'saved';

export interface ShearWallModuleProps {
  isDark: boolean;
  onToggleDark: () => void;
  onBackHome: () => void;
  initialRecordId?: string | null;
  onConsumeInitialRecord?: () => void;
  pendingMaterialPreset?: MaterialApplyPayload | null;
  onConsumeMaterialPreset?: () => void;
  versionInfo: VersionInfoContent;
  onOpenVersionModal: () => void;
  onOpenAllowlistModal: () => void;
  onOpenContentAdmin: (initialTab: ContentAdminTab) => void;
  onExportManual: () => void;
  exportingManual: boolean;
  showToast: (msg: string) => void;
  onRecordsChanged?: (records: SavedShearWallRecord[]) => void;
}

function createDefaultShearWallModel(): ShearWallDeepBeamModel {
  return {
    title: '剪力牆與深樑分析專案',
    description: '剛性樓板剪力牆側力／扭轉分配與 Timoshenko／壓拉桿（STM）深樑檢核',
    unitSystem: 'kN-m',
    subMode: 'shear_wall',
    wallPresetId: SHEAR_WALL_PRESETS[0].id,
    wallState: {
      ...SHEAR_WALL_PRESETS[0].input,
      walls: SHEAR_WALL_PRESETS[0].input.walls.map((w) => ({ ...w })),
    },
    beamPresetId: DEEP_BEAM_PRESETS[0].id,
    beamState: {
      ...DEEP_BEAM_PRESETS[0].input,
    },
  };
}

export const ShearWallModule: React.FC<ShearWallModuleProps> = ({
  isDark,
  onToggleDark,
  onBackHome,
  initialRecordId,
  onConsumeInitialRecord,
  pendingMaterialPreset,
  onConsumeMaterialPreset,
  versionInfo,
  onOpenVersionModal,
  onOpenAllowlistModal,
  onOpenContentAdmin,
  onExportManual,
  exportingManual,
  showToast,
  onRecordsChanged,
}) => {
  const [model, setModel] = useState<ShearWallDeepBeamModel>(() => {
    const draft = loadShearWallDraft();
    return draft?.model ?? createDefaultShearWallModel();
  });

  const [activeTab, setActiveTab] = useState<ShearWallActiveTab>(() => {
    const draft = loadShearWallDraft();
    return draft?.model?.subMode ?? 'shear_wall';
  });

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadShearWallDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadShearWallDraft();
    return draft?.activeRecordName ?? '';
  });

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [savedRecords, setSavedRecords] = useState<SavedShearWallRecord[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [draftNotes, setDraftNotes] = useState('');

  // Auto-save draft
  useEffect(() => {
    saveShearWallDraft({
      model,
      activeRecordId,
      activeRecordName,
      updatedAt: Date.now(),
    });
  }, [model, activeRecordId, activeRecordName]);

  // Keep header tab synced when user toggles subMode inside ShearWallDeepBeamView
  useEffect(() => {
    if (activeTab !== 'saved' && activeTab !== 'theory' && activeTab !== model.subMode) {
      setActiveTab(model.subMode);
    }
  }, [model.subMode, activeTab]);

  // Load saved records & handle Portal Home deep-link
  useEffect(() => {
    let cancelled = false;
    listShearWallRecords()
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
            setActiveTab(target.model.subMode);
            showToast(`已載入剪力牆與深樑專案「${target.name}」`);
          }
          onConsumeInitialRecord?.();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialRecordId, onConsumeInitialRecord, onRecordsChanged, showToast]);

  // Apply material preset chosen from the global MaterialLookupModal
  useEffect(() => {
    if (!pendingMaterialPreset) return;
    if (pendingMaterialPreset.kind === 'concrete' && pendingMaterialPreset.fcMpa !== undefined) {
      setModel((prev) => ({
        ...prev,
        subMode: 'deep_beam',
        beamState: {
          ...prev.beamState,
          fcMPa: pendingMaterialPreset.fcMpa!,
        },
      }));
      setActiveTab('deep_beam');
      showToast(`已帶入混凝土強度：${pendingMaterialPreset.label}`);
    } else if (pendingMaterialPreset.kind === 'rebar-grade' && pendingMaterialPreset.fyMpa !== undefined) {
      setModel((prev) => ({
        ...prev,
        subMode: 'deep_beam',
        beamState: {
          ...prev.beamState,
          fyMPa: pendingMaterialPreset.fyMpa!,
        },
      }));
      setActiveTab('deep_beam');
      showToast(`已帶入鋼筋降伏強度：${pendingMaterialPreset.label}`);
    }
    onConsumeMaterialPreset?.();
  }, [pendingMaterialPreset, onConsumeMaterialPreset, showToast]);

  const wallResult = useMemo(
    () => analyzeShearWallSystem({ ...model.wallState, unitSystem: model.unitSystem }),
    [model.wallState, model.unitSystem]
  );

  const beamResult = useMemo(
    () => analyzeDeepBeam({ ...model.beamState, unitSystem: model.unitSystem }),
    [model.beamState, model.unitSystem]
  );

  const beamStmPass =
    beamResult.stm.angleOk &&
    beamResult.stm.strutOk &&
    beamResult.stm.bearingOk &&
    beamResult.stm.shearLimitOk;

  const handleSelectNavTab = (tab: ShearWallActiveTab) => {
    setActiveTab(tab);
    if (tab === 'shear_wall' || tab === 'deep_beam') {
      setModel((prev) => (prev.subMode === tab ? prev : { ...prev, subMode: tab }));
    }
  };

  const handleResetDefaults = () => {
    const next = createDefaultShearWallModel();
    setModel(next);
    setActiveRecordId(null);
    setActiveRecordName('');
    setActiveTab(next.subMode);
    showToast('已重設為預設剪力牆與深樑範例');
  };

  const handleExportWord = async () => {
    try {
      setExportingWord(true);
      await exportShearWallWordReport(
        model,
        wallResult,
        beamResult,
        activeRecordName || model.title
      );
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'shearwall',
        detail: `匯出剪力牆與深樑計算書 Word（${activeRecordName || model.title}）`,
      });
      showToast('已匯出剪力牆與深樑計算書 Word (.docx，含 300 DPI 圖表)');
    } catch {
      showToast('Word 計算書匯出失敗，請重試');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportPdf = async () => {
    try {
      setExportingPdf(true);
      await exportShearWallPdfReport(
        model,
        wallResult,
        beamResult,
        activeRecordName || model.title
      );
      void logUsageEvent({
        action: 'export_pdf',
        moduleId: 'shearwall',
        detail: `匯出剪力牆與深樑計算書 PDF（${activeRecordName || model.title}）`,
      });
      showToast('已匯出剪力牆與深樑計算書 PDF (.pdf，含 300 DPI 圖表)');
    } catch {
      showToast('PDF 計算書匯出失敗，請重試');
    } finally {
      setExportingPdf(false);
    }
  };

  const openSaveModal = () => {
    const existing = savedRecords.find((r) => r.id === activeRecordId);
    const defaultTitle =
      model.subMode === 'shear_wall'
        ? SHEAR_WALL_PRESETS.find((p) => p.id === model.wallPresetId)?.name || '剪力牆側力分配'
        : DEEP_BEAM_PRESETS.find((p) => p.id === model.beamPresetId)?.name || '深樑壓拉桿分析';
    setDraftName(activeRecordName || defaultTitle);
    setDraftNotes(existing?.notes ?? model.description ?? '');
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async (asNew: boolean) => {
    const name = draftName.trim() || model.title || '剪力牆與深樑專案';
    const now = Date.now();
    const existing =
      !asNew && activeRecordId ? savedRecords.find((r) => r.id === activeRecordId) : undefined;
    const id = existing ? existing.id : createShearWallRecordId();

    const forceUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
    const isWall = model.subMode === 'shear_wall';
    const maxWallV = wallResult.walls.reduce((acc, w) => Math.max(acc, Math.abs(w.vTotal)), 0);

    const record: SavedShearWallRecord = {
      id,
      name,
      notes: draftNotes.trim() || undefined,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      model: { ...model, title: name },
      summary: {
        subMode: model.subMode,
        unitSystem: model.unitSystem,
        wallCount: model.wallState.walls.length,
        detailLabel: isWall
          ? `剪力牆 · ${model.wallState.walls.length} 片牆 · 剛心 (${wallResult.xR.toFixed(2)}, ${wallResult.yR.toFixed(2)})m`
          : `深樑 STM · L/h = ${beamResult.spanToDepthRatio.toFixed(2)} · 傾角 ${beamResult.stm.minThetaDeg.toFixed(1)}°`,
        metricLabel: isWall
          ? `Vmax ${maxWallV.toFixed(1)} ${forceUnit}`
          : `STM ${beamStmPass ? 'OK' : 'NG'} · δ ${beamResult.deltaTotalMm.toFixed(2)} mm`,
      },
    };

    await saveShearWallRecord(record);
    const updated = await listShearWallRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    setActiveRecordId(id);
    setActiveRecordName(name);
    setSaveModalOpen(false);
    void logUsageEvent({
      action: 'save_record',
      moduleId: 'shearwall',
      detail: `${existing ? '更新' : '儲存'}剪力牆與深樑專案「${name}」`,
    });
    showToast(existing ? `已更新專案「${name}」` : `已儲存專案「${name}」`);
  };

  const handleLoadRecord = (rec: SavedShearWallRecord) => {
    setModel(rec.model);
    setActiveRecordId(rec.id);
    setActiveRecordName(rec.name);
    setActiveTab(rec.model.subMode);
    showToast(`已載入專案「${rec.name}」`);
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteShearWallRecord(id);
    const updated = await listShearWallRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    showToast('已刪除剪力牆與深樑專案');
  };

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
          {/* Zone 1: Back to Portal + Title + Version */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onBackHome}
              title="返回主頁選單"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-700 dark:hover:bg-sky-950/60 dark:hover:text-sky-300 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>主頁</span>
            </button>
            <span className="hidden text-slate-300 sm:inline dark:text-slate-700" aria-hidden="true">
              /
            </span>
            <span className="min-w-0 truncate text-sm font-bold tracking-tight text-slate-950 sm:text-base dark:text-white">
              剪力牆與深樑分析系統
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="shrink-0 font-mono text-xs font-semibold text-slate-500 underline-offset-4 transition-colors hover:text-blue-700 hover:underline dark:text-slate-400 dark:hover:text-sky-300 whitespace-nowrap cursor-pointer"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Desktop Navigation Tabs */}
          <nav className="hidden items-center gap-5 text-sm font-medium md:flex">
            {(
              [
                { id: 'shear_wall', label: '剪力牆側力分配' },
                { id: 'deep_beam', label: '深樑與壓拉桿 (STM)' },
                { id: 'theory', label: '計算原理與公式' },
                { id: 'saved', label: `已儲存專案（${savedRecords.length}）` },
              ] as Array<{ id: ShearWallActiveTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectNavTab(tab.id)}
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
            {model.subMode === 'shear_wall' ? (
              <>
                <span className="font-mono">{model.wallState.walls.length} 片剪力牆</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  剛心 CR ({wallResult.xR.toFixed(2)}, {wallResult.yR.toFixed(2)}) m
                </span>
              </>
            ) : (
              <>
                <span className="font-mono">
                  L/h = {beamResult.spanToDepthRatio.toFixed(2)}（{beamResult.isDeepBeam ? '深樑' : '一般樑'}）
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  STM 檢核：{beamStmPass ? 'OK' : 'NG'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportWord()}
              disabled={exportingWord || exportingPdf}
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
              disabled={exportingPdf || exportingWord}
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
              <span>重設範例</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-500" />}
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
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                  已儲存的剪力牆與深樑專案（{savedRecords.length}）
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  所有專案皆儲存在本機瀏覽器，支援離線開啟與跨專案快速切換。
                </p>
              </div>
              <button
                type="button"
                onClick={openSaveModal}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                儲存目前分析
              </button>
            </div>

            {savedRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 py-12 text-center dark:border-slate-700">
                <FolderOpen className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                  尚未儲存任何剪力牆或深樑專案
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  點擊右上角「儲存專案」即可保存目前的牆體配置、載重條件與深樑壓拉桿設定。
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {savedRecords.map((rec) => {
                  const isCurrent = rec.id === activeRecordId;
                  return (
                    <div
                      key={rec.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                        isCurrent
                          ? 'border-blue-400 bg-blue-50/40 dark:border-sky-600 dark:bg-sky-950/20'
                          : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                                {rec.name}
                              </h3>
                              {isCurrent && (
                                <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-sky-500">
                                  使用中
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                              {rec.summary.detailLabel}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400">
                            {formatDate(rec.updatedAt)}
                          </span>
                        </div>
                        {rec.notes && (
                          <p className="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                            {rec.notes}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-3 dark:border-slate-800">
                        <span className="font-mono text-xs font-semibold text-blue-700 dark:text-sky-400">
                          {rec.summary.metricLabel}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleLoadRecord(rec)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                          >
                            載入
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRecord(rec.id)}
                            title="刪除此專案"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : activeTab === 'theory' ? (
          <ShearWallTheoryGuideView
            model={model}
            wallResult={wallResult}
            beamResult={beamResult}
            onJumpToMode={(mode) => handleSelectNavTab(mode)}
          />
        ) : (
          <ShearWallDeepBeamView model={model} onChangeModel={setModel} />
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
              { id: 'shear_wall', label: '剪力牆分配', Icon: Columns3 },
              { id: 'deep_beam', label: '深樑 STM', Icon: Layers },
              { id: 'theory', label: '原理公式', Icon: FileText },
              { id: 'saved', label: '已存專案', Icon: Database },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectNavTab(id)}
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
          aria-labelledby="shearwall-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Columns3 className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3
                  id="shearwall-save-modal-title"
                  className="text-sm font-bold text-slate-950 dark:text-white"
                >
                  儲存剪力牆與深樑專案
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  placeholder="例如：地下室偏心剪力牆扭轉分配檢核"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  備註說明（選填）
                </label>
                <textarea
                  rows={3}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  placeholder="例如：含 +5% 意外偏心與核心筒開裂折減 α=0.7"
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
                  另存新檔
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
