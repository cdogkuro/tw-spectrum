import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Database,
  FileEdit,
  FileText,
  HelpCircle,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
  Sun,
  Table as TableIcon,
  Wind,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { WindCalculationReportView } from './components/WindCalculationReportView';
import { WindChartsView } from './components/WindChartsView';
import { WindHelpGuideView } from './components/WindHelpGuideView';
import { WindParameterPanel } from './components/WindParameterPanel';
import { WindResultTablesView } from './components/WindResultTablesView';
import { WindSavedRecordsView } from './components/WindSavedRecordsView';
import { DEFAULT_WIND_FORM_STATE, TERRAIN_NAMES } from './data/windCodeData';
import {
  evaluateLowRiseEligibility,
  generateDefaultRectangularSurfaces,
  getLocationLabel,
  isAutoRectangularSurfaceCsv,
  parseStoryHeightText,
  runWindFormCalculation,
  serializeSurfacesToCsv,
} from './engine/windEngine';
import {
  type WindDraft,
  createWindRecordId,
  deleteWindRecord,
  importWindRecords,
  listWindRecords,
  loadWindDraft,
  loadWindDraftFromIndexedDB,
  saveWindDraft,
  saveWindDraftToIndexedDB,
  saveWindRecord,
} from './storage/windStorage';
import { logUsageEvent } from '../../utils/usageLogger';
import type { SavedWindRecord, WindFormState } from './types/wind';

type WindActiveTab = 'analysis' | 'tables' | 'charts' | 'help' | 'saved';

export interface WindModuleProps {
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
  onRecordsChanged?: (records: SavedWindRecord[]) => void;
}

export const WindModule: React.FC<WindModuleProps> = ({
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
  const [activeTab, setActiveTab] = useState<WindActiveTab>('analysis');

  const normalizeLoadedForm = (raw?: Partial<WindFormState>): WindFormState => {
    const merged: WindFormState = { ...DEFAULT_WIND_FORM_STATE, ...raw };
    const regular = merged.regular_rectangular && merged.lowrise_regular_rectangular;
    const rigid = merged.rigid_diaphragm && merged.lowrise_rigid_diaphragm;
    const opposing = merged.opposing_areas_similar && merged.lowrise_opposing_areas_similar;
    let h = merged.h;
    let n_levels = Number.isFinite(merged.n_levels) ? Math.max(1, Math.round(merged.n_levels)) : DEFAULT_WIND_FORM_STATE.n_levels;
    if (merged.storyHeightMode === 'custom') {
      try {
        const hs = parseStoryHeightText(merged.storyHeightsText);
        h = Number(hs.reduce((s, v) => s + v, 0).toFixed(6));
        n_levels = hs.length;
      } catch {
        // 保留原值並由計算引擎提示輸入錯誤
      }
    }
    const synced: WindFormState = {
      ...merged,
      h,
      n_levels,
      regular_rectangular: regular,
      lowrise_regular_rectangular: regular,
      rigid_diaphragm: rigid,
      lowrise_rigid_diaphragm: rigid,
      opposing_areas_similar: opposing,
      lowrise_opposing_areas_similar: opposing,
    };
    if (synced.method === 'low_rise' && !evaluateLowRiseEligibility(synced).eligible) {
      return { ...synced, method: 'general' };
    }
    return synced;
  };

  const [form, setForm] = useState<WindFormState>(() => {
    const draft = loadWindDraft();
    return normalizeLoadedForm(draft?.form);
  });

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadWindDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadWindDraft();
    return draft?.activeRecordName ?? '';
  });

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [savedRecords, setSavedRecords] = useState<SavedWindRecord[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');

  const initialSyncDraft = useRef<WindDraft | null>(loadWindDraft());
  const draftHydratedRef = useRef(false);
  const hasUserMutatedRef = useRef(false);
  const latestDraftRef = useRef<WindDraft>({
    form,
    activeRecordId,
    activeRecordName,
  });

  useEffect(() => {
    latestDraftRef.current = { form, activeRecordId, activeRecordName };
  }, [form, activeRecordId, activeRecordName]);

  // Hydrate latest auto-backup draft from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    loadWindDraftFromIndexedDB()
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
          if (idbDraft.form) {
            const hydrated = normalizeLoadedForm(idbDraft.form);
            latestDraftRef.current = {
              form: hydrated,
              activeRecordId: idbDraft.activeRecordId ?? null,
              activeRecordName: idbDraft.activeRecordName ?? '',
            };
            setForm(hydrated);
          }
          setActiveRecordId(idbDraft.activeRecordId ?? null);
          setActiveRecordName(idbDraft.activeRecordName ?? '');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          draftHydratedRef.current = true;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialRecordId]);

  // Auto-save draft
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    const payload: WindDraft = {
      form,
      activeRecordId,
      activeRecordName,
      updatedAt: Date.now(),
    };
    saveWindDraft(payload);
    const timer = window.setTimeout(() => {
      void saveWindDraftToIndexedDB(payload);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [form, activeRecordId, activeRecordName]);

  // Load saved records
  useEffect(() => {
    let cancelled = false;
    listWindRecords()
      .then((list) => {
        if (cancelled) return;
        setSavedRecords(list);
        onRecordsChanged?.(list);
        if (initialRecordId) {
          const target = list.find((r) => r.id === initialRecordId);
          if (target) {
            const normalized = normalizeLoadedForm(target.form);
            latestDraftRef.current = {
              form: normalized,
              activeRecordId: target.id,
              activeRecordName: target.name,
            };
            setForm(normalized);
            setActiveRecordId(target.id);
            setActiveRecordName(target.name);
            setActiveTab('analysis');
            showToast(`已載入風力專案「${target.name}」`);
          }
          onConsumeInitialRecord?.();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialRecordId, onConsumeInitialRecord, onRecordsChanged, showToast]);

  const { result, error } = useMemo(() => runWindFormCalculation(form), [form]);

  const handleFormChange = (updater: (prev: WindFormState) => WindFormState) => {
    hasUserMutatedRef.current = true;
    const prev = latestDraftRef.current.form;
    let next = updater(prev);

    // 確保高度與分層數在自訂／均分模式下皆與實際計算一致
    if (next.storyHeightMode === 'custom') {
      try {
        const hs = parseStoryHeightText(next.storyHeightsText);
        next = {
          ...next,
          h: Number(hs.reduce((s, v) => s + v, 0).toFixed(6)),
          n_levels: hs.length,
        };
      } catch {
        // 使用者尚在編輯自訂樓高字串時保留原值，由計算區顯示錯誤提示
      }
    } else if (Number.isFinite(next.n_levels) && next.n_levels >= 1) {
      const roundedLevels = Math.round(next.n_levels);
      if (roundedLevels !== next.n_levels) {
        next = { ...next, n_levels: roundedLevels };
      }
    }

    // 若原本為「帶入矩形」產生之逐表面資料且未手動修改，幾何變更時自動同步更新
    const geometryChanged =
      prev.h !== next.h ||
      prev.B !== next.B ||
      prev.L !== next.L ||
      prev.n_levels !== next.n_levels ||
      prev.storyHeightMode !== next.storyHeightMode ||
      prev.storyHeightsText !== next.storyHeightsText;
    if (
      geometryChanged &&
      next.surfaceCsvText === prev.surfaceCsvText &&
      isAutoRectangularSurfaceCsv(prev)
    ) {
      try {
        const regenerated = generateDefaultRectangularSurfaces(next);
        next = {
          ...next,
          surfaceCsvText: serializeSurfacesToCsv(regenerated),
        };
      } catch {
        // 幾何暫時無效時不覆寫
      }
    }

    let fallbackReason: string | null = null;
    if (next.method === 'low_rise') {
      const check = evaluateLowRiseEligibility(next);
      if (!check.eligible) {
        fallbackReason = check.reasons[0] ?? '未滿足 2.13 節必要條件';
        next = { ...next, method: 'general' };
      }
    }
    latestDraftRef.current = { ...latestDraftRef.current, form: next };
    setForm(next);
    if (fallbackReason) {
      showToast(`已自動切回一般法：${fallbackReason}`);
    }
  };

  const handleSyncSurfacesToGeometry = (mode: 'regenerate' | 'auto') => {
    handleFormChange((prev) => {
      if (mode === 'auto') {
        return { ...prev, surfaceCsvText: '' };
      }
      try {
        const regenerated = generateDefaultRectangularSurfaces(prev);
        return { ...prev, surfaceCsvText: serializeSurfacesToCsv(regenerated) };
      } catch {
        return prev;
      }
    });
    showToast(
      mode === 'auto'
        ? '已切回自動依建築高度與樓層建立逐表面資料'
        : '已依目前建築高度與樓層重新帶入矩形逐表面資料'
    );
  };

  const handleResetDefaults = () => {
    hasUserMutatedRef.current = true;
    latestDraftRef.current = {
      form: DEFAULT_WIND_FORM_STATE,
      activeRecordId: null,
      activeRecordName: '',
    };
    setForm(DEFAULT_WIND_FORM_STATE);
    setActiveRecordId(null);
    setActiveRecordName('');
    showToast('已重設為預設風力計算參數');
  };

  const openSaveModal = () => {
    const existing = savedRecords.find((r) => r.id === activeRecordId);
    setDraftName(activeRecordName || `${getLocationLabel(form)}_${form.h}m`);
    setDraftNotes(existing?.notes ?? '');
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async (asNew: boolean) => {
    const name = draftName.trim() || `${getLocationLabel(form)}_${form.h}m`;
    const now = Date.now();
    const existing = !asNew && activeRecordId ? savedRecords.find((r) => r.id === activeRecordId) : undefined;
    const id = existing ? existing.id : createWindRecordId();
    const record: SavedWindRecord = {
      id,
      name,
      notes: draftNotes.trim() || undefined,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      form,
      summary: {
        methodLabel: form.method === 'general' ? '一般法' : '低矮簡化法',
        locationLabel: getLocationLabel(form),
        terrainLabel: TERRAIN_NAMES[form.terrain].split('（')[0],
        dimensionsLabel: `${form.h}×${form.B}×${form.L}m`,
        v10c: form.v10c,
        baseShearDTf: result ? result.base_shear_D / 1000 : 0,
      },
    };
    await saveWindRecord(record);
    void logUsageEvent({
      action: 'save_record',
      moduleId: 'wind',
      detail: `${existing ? '更新' : '儲存'}耐風專案：${name}`,
    });
    const updatedList = await listWindRecords();
    setSavedRecords(updatedList);
    onRecordsChanged?.(updatedList);
    setActiveRecordId(id);
    setActiveRecordName(name);
    setSaveModalOpen(false);
    showToast(existing ? `已更新風力專案「${name}」` : `已儲存風力專案「${name}」`);
  };

  const handleLoadRecord = (record: SavedWindRecord) => {
    hasUserMutatedRef.current = true;
    const normalized = normalizeLoadedForm(record.form);
    latestDraftRef.current = {
      form: normalized,
      activeRecordId: record.id,
      activeRecordName: record.name,
    };
    setForm(normalized);
    setActiveRecordId(record.id);
    setActiveRecordName(record.name);
    setActiveTab('analysis');
    showToast(
      record.form.method === 'low_rise' && normalized.method === 'general'
        ? `已載入專案「${record.name}」（未符 2.13 節條件，已切換為一般法）`
        : `已載入風力專案「${record.name}」`
    );
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteWindRecord(id);
    const updatedList = await listWindRecords();
    setSavedRecords(updatedList);
    onRecordsChanged?.(updatedList);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    showToast('已刪除該筆風力專案');
  };

  const handleImportRecords = async (records: SavedWindRecord[]) => {
    await importWindRecords(records);
    const updatedList = await listWindRecords();
    setSavedRecords(updatedList);
    onRecordsChanged?.(updatedList);
  };

  const locationLabel = getLocationLabel(form);

  return (
    <>
      {/* Top Bar */}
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
              台灣建築物耐風設計風力計算系統
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              title={`目前版本 ${versionInfo.currentVersion}（點擊檢視版本紀錄）`}
              className="shrink-0 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-sky-600 dark:hover:bg-sky-950/60 dark:hover:text-sky-300"
            >
              {versionInfo.currentVersion}
            </button>
          </div>

          {/* Zone 2: Desktop Navigation Tabs */}
          <nav className="hidden items-center gap-5 text-sm font-medium md:flex">
            {(
              [
                { id: 'analysis', label: '計算結果' },
                { id: 'tables', label: '計算表格' },
                { id: 'charts', label: '風壓／風力圖' },
                { id: 'help', label: '參數說明' },
                { id: 'saved', label: `已儲存專案（${savedRecords.length}）` },
              ] as Array<{ id: WindActiveTab; label: string }>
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
              {activeRecordName || locationLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>{form.method === 'general' ? '一般法' : '低矮建築物簡化法'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">V₁₀(C) = {form.v10c} m/s</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              h×B×L = {result ? result.input.h : form.h}×{form.B}×{form.L} m ·{' '}
              {result ? result.input.n_levels : Math.max(1, Math.round(form.n_levels))} 層
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重設參數</span>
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

        {/* Main Content Grid: Parameter Panel + Result Tabs */}
        {activeTab === 'saved' ? (
          <WindSavedRecordsView
            records={savedRecords}
            activeRecordId={activeRecordId}
            onLoad={handleLoadRecord}
            onDelete={(id) => void handleDeleteRecord(id)}
            onImport={handleImportRecords}
            onToast={showToast}
          />
        ) : activeTab === 'help' ? (
          <WindHelpGuideView />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
            <aside className="no-print">
              <WindParameterPanel form={form} onChange={handleFormChange} />
            </aside>

            <section className="min-w-0 space-y-4">
              {error ? (
                <div className="flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <div>
                    <div className="font-bold">輸入參數錯誤</div>
                    <p className="mt-1">{error}</p>
                  </div>
                </div>
              ) : result ? (
                activeTab === 'analysis' ? (
                  <WindCalculationReportView
                    result={result}
                    projectName={activeRecordName || locationLabel}
                    onToast={showToast}
                  />
                ) : activeTab === 'tables' ? (
                  <WindResultTablesView
                    result={result}
                    projectName={activeRecordName || locationLabel}
                    onSyncSurfacesToGeometry={handleSyncSurfacesToGeometry}
                  />
                ) : (
                  <WindChartsView result={result} isDark={isDark} />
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
              { id: 'analysis', label: '結果', Icon: FileText },
              { id: 'tables', label: '表格', Icon: TableIcon },
              { id: 'charts', label: '圖形', Icon: BarChart3 },
              { id: 'help', label: '說明', Icon: HelpCircle },
              { id: 'saved', label: '專案', Icon: Database },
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
          aria-labelledby="wind-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Wind className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3
                  id="wind-save-modal-title"
                  className="text-sm font-bold text-slate-950 dark:text-white"
                >
                  儲存風力分析專案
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
                  placeholder="輸入專案名稱"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-slate-300">
                  備註（選填）
                </label>
                <textarea
                  rows={3}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  placeholder="例如：主系統耐風檢核、含女兒牆與山脊地形加速"
                />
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
                  另存新專案
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmSave(false)}
                className="min-h-[36px] rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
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
