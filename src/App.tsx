import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Database,
  FileText,
  Info,
  LogOut,
  Moon,
  Save,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from './auth/AuthContext';
import { AllowlistManagerModal } from './components/AllowlistManagerModal';
import { CalculationBookView } from './components/CalculationBookView';
import { ParameterPanel } from './components/ParameterPanel';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SavedRecordsView } from './components/SavedRecordsView';
import { SpectrumChart } from './components/SpectrumChart';
import { StoryForceDistributionCard } from './components/StoryForceDistributionCard';
import { Vs30Modal } from './components/Vs30Modal';
import {
  DEFAULT_SOIL_LAYERS,
  DEFAULT_SPECTRUM_INPUT,
  calculateSpectrum,
} from './engine/spectrumEngine';
import {
  type SpectrumDraft,
  createRecordId,
  deleteSpectrumRecord,
  importSpectrumRecords,
  listSpectrumRecords,
  loadSpectrumDraft,
  loadSpectrumDraftFromIndexedDB,
  saveSpectrumDraft,
  saveSpectrumDraftToIndexedDB,
  saveSpectrumRecord,
} from './storage/spectrumStorage';
import type {
  SavedSpectrumRecord,
  SoilLayerInput,
  SpectrumDisplayMode,
  SpectrumInput,
} from './types/spectrum';

type ActiveTab = 'spectrum' | 'report' | 'saved';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('spectrum');

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tw_spectrum_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [input, setInput] = useState<SpectrumInput>(() => {
    const draft = loadSpectrumDraft();
    return draft?.input ? { ...DEFAULT_SPECTRUM_INPUT, ...draft.input } : DEFAULT_SPECTRUM_INPUT;
  });

  const [soilLayers, setSoilLayers] = useState<SoilLayerInput[]>(() => {
    const draft = loadSpectrumDraft();
    return draft?.soilLayers && draft.soilLayers.length > 0
      ? draft.soilLayers
      : DEFAULT_SOIL_LAYERS;
  });

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadSpectrumDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadSpectrumDraft();
    return draft?.activeRecordName ?? '';
  });

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();
  const [savedRecords, setSavedRecords] = useState<SavedSpectrumRecord[]>([]);
  const [compareRecordId, setCompareRecordId] = useState<string | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [vs30ModalOpen, setVs30ModalOpen] = useState(false);
  const [allowlistModalOpen, setAllowlistModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [rGuideModalOpen, setRGuideModalOpen] = useState(false);

  useEffect(() => {
    if (!rGuideModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRGuideModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rGuideModalOpen]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const themeColorMetas = document.querySelectorAll('meta[name="theme-color"]');
    themeColorMetas.forEach((meta) => {
      meta.setAttribute('content', isDark ? '#020617' : '#ffffff');
    });
    try {
      localStorage.setItem('tw_spectrum_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  const initialSyncDraft = useRef<SpectrumDraft | null>(loadSpectrumDraft());
  const draftHydratedRef = useRef(false);
  const hasUserMutatedRef = useRef(false);
  const latestDraftRef = useRef<SpectrumDraft>({
    input,
    soilLayers,
    activeRecordId,
    activeRecordName,
  });

  useEffect(() => {
    latestDraftRef.current = {
      input,
      soilLayers,
      activeRecordId,
      activeRecordName,
    };
  }, [input, soilLayers, activeRecordId, activeRecordName]);

  // Hydrate latest auto-backup draft from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    loadSpectrumDraftFromIndexedDB()
      .then((idbDraft) => {
        if (cancelled) return;
        const syncTs = initialSyncDraft.current?.updatedAt ?? 0;
        const idbTs = idbDraft?.updatedAt ?? 0;
        if (
          idbDraft &&
          !hasUserMutatedRef.current &&
          (!initialSyncDraft.current || idbTs > syncTs)
        ) {
          if (idbDraft.input) {
            setInput({ ...DEFAULT_SPECTRUM_INPUT, ...idbDraft.input });
          }
          if (idbDraft.soilLayers && idbDraft.soilLayers.length > 0) {
            setSoilLayers(idbDraft.soilLayers);
          }
          setActiveRecordId(idbDraft.activeRecordId ?? null);
          setActiveRecordName(idbDraft.activeRecordName ?? '');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          draftHydratedRef.current = true;
          if (hasUserMutatedRef.current) {
            void saveSpectrumDraftToIndexedDB({
              ...latestDraftRef.current,
              updatedAt: Date.now(),
            });
          }
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    listSpectrumRecords().then(setSavedRecords).catch(() => {});
  }, []);

  // Auto-backup draft to IndexedDB whenever parameters change (debounced)
  const isFirstRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    hasUserMutatedRef.current = true;
    if (!draftHydratedRef.current) return;

    const draftPayload: SpectrumDraft = {
      input,
      soilLayers,
      activeRecordId,
      activeRecordName,
      updatedAt: Date.now(),
    };

    // Keep synchronous backup immediately updated
    saveSpectrumDraft(draftPayload);

    const timer = window.setTimeout(() => {
      void saveSpectrumDraftToIndexedDB(draftPayload);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [input, soilLayers, activeRecordId, activeRecordName]);

  // Flush latest draft immediately if tab is backgrounded, refreshed, or closed
  useEffect(() => {
    const flushDraft = () => {
      if (!draftHydratedRef.current && !hasUserMutatedRef.current) return;
      const payload: SpectrumDraft = {
        ...latestDraftRef.current,
        updatedAt: Date.now(),
      };
      saveSpectrumDraft(payload);
      void saveSpectrumDraftToIndexedDB(payload);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushDraft();
      }
    };

    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const result = useMemo(() => calculateSpectrum(input), [input]);

  const compareResult = useMemo(() => {
    if (!compareRecordId) return null;
    const found = savedRecords.find((r) => r.id === compareRecordId);
    if (!found) return null;
    return {
      name: found.name,
      result: calculateSpectrum({ ...DEFAULT_SPECTRUM_INPUT, ...found.input }),
    };
  }, [compareRecordId, savedRecords]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  };

  const openSaveModal = () => {
    const existing = activeRecordId
      ? savedRecords.find((r) => r.id === activeRecordId)
      : undefined;
    setDraftName(existing?.name || activeRecordName || `${result.locationLabel} 耐震分析`);
    setDraftNotes(existing?.notes || '');
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async (saveAsNew: boolean) => {
    const cleanName = draftName.trim() || `${result.locationLabel} 耐震分析`;
    const now = Date.now();
    const existing =
      !saveAsNew && activeRecordId
        ? savedRecords.find((r) => r.id === activeRecordId)
        : undefined;

    const record: SavedSpectrumRecord = {
      id: existing ? existing.id : createRecordId(),
      name: cleanName,
      notes: draftNotes.trim(),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      input: { ...input },
      soilLayers: [...soilLayers],
      summary: {
        locationLabel: result.locationLabel,
        soilLabel: result.soilLabel,
        Sds: result.Sds,
        Sd1: result.Sd1,
        T0Damped: result.T0Damped,
        Sms: result.Sms,
        dampingRatio: result.dampingRatio,
        usedPeriod: result.usedPeriod,
        saDStruct: result.saDStruct,
        saMStruct: result.saMStruct,
        Vd: result.Vd,
        controllingKey: result.controllingKey,
        nearFaultActive: result.nearFaultActive,
      },
    };

    await saveSpectrumRecord(record);
    const updatedList = await listSpectrumRecords();
    setSavedRecords(updatedList);
    setActiveRecordId(record.id);
    setActiveRecordName(record.name);
    setSaveModalOpen(false);
    showToast(existing ? `已更新專案「${record.name}」` : `已儲存至平板本機「${record.name}」`);
  };

  const handleLoadRecord = (record: SavedSpectrumRecord) => {
    setInput({ ...DEFAULT_SPECTRUM_INPUT, ...record.input });
    if (record.soilLayers && record.soilLayers.length > 0) {
      setSoilLayers(record.soilLayers);
    }
    setActiveRecordId(record.id);
    setActiveRecordName(record.name);
    setActiveTab('spectrum');
    showToast(`已載入專案「${record.name}」`);
  };

  const handleToggleCompare = (record: SavedSpectrumRecord) => {
    if (compareRecordId === record.id) {
      setCompareRecordId(null);
      showToast('已取消疊圖對照');
    } else {
      setCompareRecordId(record.id);
      setActiveTab('spectrum');
      showToast(`已加入疊圖對照「${record.name}」`);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteSpectrumRecord(id);
    const updatedList = await listSpectrumRecords();
    setSavedRecords(updatedList);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    if (compareRecordId === id) {
      setCompareRecordId(null);
    }
    showToast('已刪除該筆專案資料');
  };

  const handleImportRecords = async (records: SavedSpectrumRecord[]) => {
    await importSpectrumRecords(records);
    const updatedList = await listSpectrumRecords();
    setSavedRecords(updatedList);
  };

  const setDisplayMode = (mode: SpectrumDisplayMode) => {
    setInput((prev) => ({ ...prev, spectrumDisplay: mode }));
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Top Bar Contract: 3 single-line zones with iOS Dynamic Island / Notch safe-area inset */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe px-safe backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <span className="min-w-0 truncate text-sm font-bold tracking-tight text-slate-950 sm:text-base dark:text-white">
            台灣耐震設計反應譜及地震力計算系統
          </span>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="hidden items-center gap-7 text-sm font-medium md:flex">
            <button
              type="button"
              onClick={() => setActiveTab('spectrum')}
              className={`min-h-[40px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'spectrum'
                  ? 'border-blue-600 text-slate-950 dark:border-sky-400 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              反應譜計算
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className={`min-h-[40px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'report'
                  ? 'border-blue-600 text-slate-950 dark:border-sky-400 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              完整計算書
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`min-h-[40px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'saved'
                  ? 'border-blue-600 text-slate-950 dark:border-sky-400 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              已儲存專案（{savedRecords.length}）
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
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
              {activeRecordName || result.locationLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>{result.soilLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">T = {result.usedPeriod.toFixed(3)}s</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">ξ = {result.dampingRatio.toFixed(1)}%</span>
            {result.nearFaultActive && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-700 dark:text-amber-400">
                  近斷層包絡（{result.faultDetails.length} 斷層）
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'spectrum' && (
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800/80">
                {(
                  [
                    { id: 'all', label: '全部譜線' },
                    { id: 'dbe', label: '僅 DBE' },
                    { id: 'mce', label: '僅 MCE' },
                    { id: 'moderate', label: '僅中小度' },
                  ] as const
                ).map((opt) => {
                  const isActive =
                    opt.id === 'all'
                      ? input.spectrumDisplay === 'all' || input.spectrumDisplay === 'both'
                      : input.spectrumDisplay === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDisplayMode(opt.id)}
                      className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-950 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-500" />
              )}
              <span>{isDark ? '淺色' : '深色'}</span>
            </button>

            <PWAInstallButton />

            {isAdmin && (
              <button
                type="button"
                onClick={() => setAllowlistModalOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-950 whitespace-nowrap shrink-0"
              >
                <Shield className="h-4 w-4" />
                <span>白名單管理</span>
                {pendingRequestCount > 0 && (
                  <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    {pendingRequestCount}
                  </span>
                )}
              </button>
            )}

            {user?.email && (
              <button
                type="button"
                onClick={() => void signOut()}
                title={`目前登入：${user.email}（點擊登出）`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <span className="hidden max-w-[140px] truncate font-mono text-[11px] sm:inline">
                  {user.email}
                </span>
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span>登出</span>
              </button>
            )}
          </div>
        </div>

        {activeTab === 'spectrum' ? (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
            {/* Left Complete Parameter Column */}
            <ParameterPanel
              input={input}
              result={result}
              onChange={setInput}
              onOpenVs30={() => setVs30ModalOpen(true)}
            />

            {/* Right Analysis Stage */}
            <div className="space-y-5">
              {/* 4-Column Key Engineering Readouts */}
              <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    最小水平設計地震力 Vd
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1 font-mono text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
                    <span>{result.Vd.toFixed(2)}</span>
                    <span className="text-xs font-normal text-slate-400">tf</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {result.controllingFormula} · {((result.Vd / result.weight) * 100).toFixed(2)}% W
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    設計譜加速度 SaD(T)
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1 font-mono text-2xl font-bold tabular-nums text-blue-700 dark:text-sky-400">
                    <span>{result.saDStruct.toFixed(4)}</span>
                    <span className="text-xs font-normal text-slate-400">g</span>
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    SDS {result.Sds.toFixed(3)} · 中小度 SaD*{' '}
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {result.saDModerateStruct.toFixed(4)}g
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    最大考量譜加速度 SaM(T)
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                    <span>{result.saMStruct.toFixed(4)}</span>
                    <span className="text-xs font-normal text-slate-400">g</span>
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    SMS {result.Sms.toFixed(3)} · FuM {result.fuMce.toFixed(3)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    阻尼修正轉換週期 T0D
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    <span>{result.T0Damped.toFixed(3)}</span>
                    <span className="text-xs font-normal text-slate-400">sec</span>
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    原始 {result.T0.toFixed(3)}s · MCE {result.T0MceDamped.toFixed(3)}s
                  </div>
                </div>
              </section>

              {/* Near-Fault Layer Controls */}
              {result.nearFaultActive && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    近斷層曲線顯示控制
                  </span>
                  <div className="flex flex-wrap items-center gap-5">
                    <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={input.showBaseSpectrum}
                        onChange={(e) =>
                          setInput((prev) => ({ ...prev, showBaseSpectrum: e.target.checked }))
                        }
                        className="h-4 w-4 accent-blue-600 dark:accent-sky-400"
                      />
                      一般工址反應譜
                    </label>
                    <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={input.showIndividualFaults}
                        onChange={(e) =>
                          setInput((prev) => ({
                            ...prev,
                            showIndividualFaults: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 accent-blue-600 dark:accent-sky-400"
                      />
                      各別斷層反應譜
                    </label>
                    <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={input.showEnvelope}
                        onChange={(e) =>
                          setInput((prev) => ({ ...prev, showEnvelope: e.target.checked }))
                        }
                        className="h-4 w-4 accent-blue-600 dark:accent-sky-400"
                      />
                      包絡設計反應譜
                    </label>
                  </div>
                </div>
              )}

              {/* Primary Interactive Spectrum Chart */}
              <SpectrumChart
                result={result}
                compareResult={compareResult}
                displayMode={input.spectrumDisplay}
                showBaseSpectrum={input.showBaseSpectrum}
                showIndividualFaults={input.showIndividualFaults}
                showEnvelope={input.showEnvelope}
                isDark={isDark}
                recordName={activeRecordName || result.locationLabel}
                onClearCompare={() => setCompareRecordId(null)}
              />

              {/* Three-Force Seismic Shear Comparison */}
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      三種水平設計地震力檢核比較（規範 2.10 節）
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      最小水平設計地震力 Vd = max(V, V*, Vm)
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    {
                      key: 'V' as const,
                      title: 'V · 避免設計地震無法修復',
                      formula: '公式 2-1 · (SaD/Fu)m',
                      value: result.V,
                    },
                    {
                      key: 'V_star' as const,
                      title: 'V* · 避免中小度地震降伏',
                      formula: result.isTaipei
                        ? '公式 2-13b · 台北盆地'
                        : '公式 2-13a · 一般工址基準',
                      value: result.VStar,
                    },
                    {
                      key: 'Vm' as const,
                      title: 'Vm · 避免最大考量地震崩塌',
                      formula: '公式 2-13c · (SaM/FuM)m',
                      value: result.Vm,
                    },
                  ].map((item) => {
                    const isGov = result.controllingKey === item.key;
                    const pct = result.Vd > 0 ? Math.min(100, (item.value / result.Vd) * 100) : 0;
                    return (
                      <div
                        key={item.key}
                        className={`rounded-lg border p-3.5 ${
                          isGov
                            ? 'border-blue-300 bg-blue-50/50 dark:border-sky-700 dark:bg-sky-950/35'
                            : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {item.title}
                          </span>
                          {isGov && (
                            <span className="text-[11px] font-semibold text-blue-700 dark:text-sky-400">
                              ★ 控制值
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
                          <span className="text-xl font-bold text-slate-950 dark:text-white">
                            {item.value.toFixed(2)}{' '}
                            <span className="text-xs font-normal text-slate-400">tf</span>
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            C = {(item.value / result.weight).toFixed(4)}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            style={{ width: `${pct.toFixed(1)}%` }}
                            className={`h-full rounded-full ${
                              isGov
                                ? 'bg-blue-600 dark:bg-sky-400'
                                : 'bg-slate-400 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.formula}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Extended Code Checks: Basement (2.12), Drift (2.16), Vertical (2.18) */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3 dark:border-slate-800">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      地下部分水平震度（規範 2.12 節）
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-lg font-bold text-slate-950 dark:text-white">
                        K = {result.basementForce.kDesign.toFixed(4)}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        H={result.basementForce.effectiveDepthM.toFixed(1)}m
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      K* {result.basementForce.kModerate.toFixed(4)} · KM{' '}
                      {result.basementForce.kMce.toFixed(4)} · Fb{' '}
                      {result.basementForce.forceDesign.toFixed(1)} tf
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      層間位移角檢核地震力（規範 2.16 節）
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-lg font-bold text-slate-950 dark:text-white">
                        {result.driftForce.vDrift.toFixed(2)}{' '}
                        <span className="text-xs font-normal text-slate-400">tf</span>
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Δ/h ≤ 0.005
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      C = {result.driftForce.cDrift.toFixed(4)} · 為 Vd 之{' '}
                      {(result.driftForce.scaleRatioToVd * 100).toFixed(1)}%
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        柱垂直地震力（規範 2.18 節）
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          result.verticalForce.siteCategory === 'near_fault'
                            ? 'text-amber-700 dark:text-amber-400'
                            : result.verticalForce.siteCategory === 'taipei'
                              ? 'text-blue-700 dark:text-sky-400'
                              : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {result.verticalForce.siteCategoryLabel}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-lg font-bold text-slate-950 dark:text-white">
                        {result.verticalForce.columnUnitLengthCoeff.toFixed(4)}
                      </span>
                      <span className="font-sans text-xs text-slate-500 dark:text-slate-400">
                        × 單位長度重量
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                      {result.verticalForce.isNearFaultZone ? (
                        <>
                          0.80 S<sub>DS</sub> I / (3α<sub>y</sub>)
                        </>
                      ) : (
                        <>
                          0.40 S<sub>DS</sub> I / (2α<sub>y</sub>)
                        </>
                      )}{' '}
                      = {result.verticalForce.substitutionText}
                    </div>
                    {result.verticalForce.isNearFaultZone && !result.nearFaultActive && (
                      <div className="mt-1 text-[10px] text-amber-700 dark:text-amber-400">
                        表列近斷層區（可於左側 04 勾選斷層距離更新包絡 S<sub>DS</sub>）
                      </div>
                    )}
                    <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                      一般區域與臺北盆地工址為單位長度重量乘以{' '}
                      <span className="font-mono">
                        0.40S<sub>DS</sub>I/(2α<sub>y</sub>)
                      </span>
                      ；近斷層工址為單位長度重量乘以{' '}
                      <span className="font-mono">
                        0.80S<sub>DS</sub>I/(3α<sub>y</sub>)
                      </span>
                      。
                    </p>
                  </div>
                </div>
              </section>

              {/* Detailed Seismic Parameter Audit Summary Table */}
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      地震力詳細參數匯總表
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      彙整計算過程各項關鍵係數（Z、T、I、αy、R/Ra、Fu/FuM、W 與修正比值），供快速稽核比對
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    控制基準：{result.controllingFormula}
                  </span>
                </div>

                <div className="mt-3.5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950/70 dark:text-slate-400">
                      <tr className="border-b border-slate-200 dark:border-slate-800">
                        <th className="w-28 px-3 py-2 font-medium">參數符號</th>
                        <th className="px-3 py-2 font-medium">參數項目</th>
                        <th className="px-3 py-2 font-medium">計算採用值</th>
                        <th className="hidden px-3 py-2 font-medium sm:table-cell">規範依據 / 補充說明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(
                        [
                          {
                            symbol: 'Z (EPA)',
                            label: '工址等值地表水平加速度係數',
                            value: `${(0.4 * result.Sds).toFixed(4)} g`,
                            note: `Z = 0.4 SDS（MCE：ZM = ${(0.4 * result.Sms).toFixed(4)} g · 柱垂直係數 = ${result.verticalForce.columnUnitLengthCoeff.toFixed(4)}）`,
                          },
                          {
                            symbol: 'SDS / SD1',
                            label: '設計地震工址譜加速度係數',
                            value: `${result.Sds.toFixed(3)} g / ${result.Sd1.toFixed(3)} g`,
                            note: result.isTaipei
                              ? `${result.taipeiZoneLabel}（表 2-6(c) 直接給定）`
                              : `Fa = ${result.faD?.toFixed(2) ?? '—'}，Fv = ${result.fvD?.toFixed(2) ?? '—'}（SsD=${result.ssD.toFixed(3)}, S1D=${result.s1D.toFixed(3)}）`,
                          },
                          {
                            symbol: 'SMS / SM1',
                            label: '最大考量地震工址譜加速度係數',
                            value: `${result.Sms.toFixed(3)} g / ${result.Sm1.toFixed(3)} g`,
                            note: result.isTaipei
                              ? `${result.taipeiZoneLabel}（表 2-6(c) 直接給定）`
                              : `FaM = ${result.faM?.toFixed(2) ?? '—'}，FvM = ${result.fvM?.toFixed(2) ?? '—'}（SsM=${result.ssM.toFixed(3)}, S1M=${result.s1M.toFixed(3)}）`,
                          },
                          {
                            symbol: 'ξ / Bs / B1',
                            label: '有效阻尼比與阻尼修正係數',
                            value: `${result.dampingRatio.toFixed(1)}% · ${result.bs.toFixed(2)} / ${result.b1.toFixed(2)}`,
                            note: '規範表 3-1 線性內插（阻尼修正短週期 SDS/Bs = ' + result.SdsDamped.toFixed(3) + ' g）',
                          },
                          {
                            symbol: 'T',
                            label: '採用基本振動週期',
                            value: `${result.usedPeriod.toFixed(3)} sec`,
                            note: `${result.isCustomPeriod ? '自訂週期' : '經驗公式'}（經驗值 ${result.empiricalPeriod.toFixed(3)}s · 上限 1.4T = ${result.maxAllowedPeriod.toFixed(3)}s）`,
                          },
                          {
                            symbol: 'T0D / T0M',
                            label: '阻尼修正轉換週期',
                            value: `${result.T0Damped.toFixed(3)} s / ${result.T0MceDamped.toFixed(3)} s`,
                            note: `DBE 轉折點 0.2T0D = ${result.tsD.toFixed(3)}s · 2.5T0D = ${result.tlD.toFixed(3)}s`,
                          },
                          {
                            symbol: 'I',
                            label: '建築物用途係數',
                            value: result.importanceFactor.toFixed(2),
                            note: `${result.buildingClass}建築物（規範 2.8 節）`,
                          },
                          {
                            symbol: 'αy',
                            label: '起始降伏地震力放大倍數',
                            value: result.alphaY.toFixed(2),
                            note: '規範 2.2 節（極限設計法鋼構 1.2 / RC 1.5 / 容許應力法 1.0）',
                          },
                          {
                            symbol: 'R / Ra',
                            label: '結構系統韌性容量與容許韌性容量',
                            value: `${result.R.toFixed(2)} / ${result.Ra.toFixed(3)}`,
                            note: result.isTaipei
                              ? '臺北盆地公式 2-11：Ra = 1 + (R − 1) / 2.0'
                              : '一般／近斷層公式 2-10：Ra = 1 + (R − 1) / 1.5',
                            isRRow: true,
                          },
                          {
                            symbol: 'Fu / FuM',
                            label: '結構系統地震力折減係數',
                            value: `${result.fuDbe.toFixed(3)} / ${result.fuMce.toFixed(3)}`,
                            note: '公式 2-12（Fu 採 Ra 計算；FuM 採 R 計算）',
                          },
                          {
                            symbol: 'W / hn',
                            label: '建築物總重量與高度',
                            value: `${result.weight.toFixed(1)} tf · ${result.buildingHeight.toFixed(2)} m`,
                            note: `地上 ${result.verticalDistribution.storyCount} 層${result.verticalDistribution.isCustomStories ? '（自訂各層）' : '（均勻樓層）'}`,
                          },
                          {
                            symbol: 'SaD / SaM / SaD*',
                            label: '結構週期處譜加速度',
                            value: `${result.saDStruct.toFixed(4)} / ${result.saMStruct.toFixed(4)} / ${result.saDModerateStruct.toFixed(4)} g`,
                            note: `中小度 SaD* = SaD${result.nearFaultActive ? ',base' : ''}/${result.moderateDivisor}（規範 2.10.1 節）`,
                          },
                          {
                            symbol: '(SaD/Fu)m',
                            label: '設計地震修正譜加速度比值',
                            value: result.sadFuM.toFixed(4),
                            note: `未修正 SaD/Fu = ${result.sadFuRatio.toFixed(4)}（公式 2-2）${result.nearFaultActive ? ` · 基準修正 ${result.baseSadFuM.toFixed(4)}` : ''}`,
                          },
                          {
                            symbol: '(SaM/FuM)m',
                            label: '最大考量地震修正譜加速度比值',
                            value: result.samFumM.toFixed(4),
                            note: `未修正 SaM/FuM = ${result.samFumRatio.toFixed(4)}（公式 2-16d）`,
                          },
                          {
                            symbol: 'C = Vd / W',
                            label: '最小水平設計地震力係數與基底剪力',
                            value: `${(result.Vd / result.weight).toFixed(4)}（Vd = ${result.Vd.toFixed(2)} tf）`,
                            note: `V = ${result.V.toFixed(2)} · V* = ${result.VStar.toFixed(2)} · Vm = ${result.Vm.toFixed(2)} tf`,
                            highlight: true,
                          },
                        ] as Array<{
                          symbol: string;
                          label: string;
                          value: string;
                          note: string;
                          highlight?: boolean;
                          isRRow?: boolean;
                        }>
                      ).map((row) => (
                        <tr
                          key={row.symbol}
                          className={
                            row.highlight
                              ? 'bg-blue-50/70 font-semibold dark:bg-sky-950/35'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                          }
                        >
                          <td className="px-3 py-2 font-mono font-semibold text-blue-700 dark:text-sky-400">
                            {row.symbol}
                          </td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{row.label}</span>
                              {row.isRRow && (
                                <button
                                  type="button"
                                  onClick={() => setRGuideModalOpen(true)}
                                  aria-label="檢視 R / Ra 選取準則與韌性容量說明"
                                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50/80 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/70"
                                >
                                  <Info className="h-3 w-3 shrink-0" />
                                  <span>選取準則</span>
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                            {row.value}
                          </td>
                          <td className="hidden px-3 py-2 text-slate-500 sm:table-cell dark:text-slate-400">
                            {row.note}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Story-by-Story Vertical Seismic Force Distribution, Base Shear & Overturning Moment */}
              <StoryForceDistributionCard
                result={result}
                isDark={isDark}
                recordName={activeRecordName || result.locationLabel}
                onStoryCountChange={(nextCount) =>
                  setInput((prev) => ({
                    ...prev,
                    storyCount: nextCount,
                    customStories: [],
                  }))
                }
                onCustomStoriesChange={(customStories, totalHeight, totalWeight) =>
                  setInput((prev) => ({
                    ...prev,
                    storyCount: customStories.length,
                    buildingHeight: totalHeight,
                    weight: totalWeight,
                    customStories,
                  }))
                }
                onResetUniformStories={() =>
                  setInput((prev) => ({
                    ...prev,
                    customStories: [],
                  }))
                }
              />
            </div>
          </div>
        ) : activeTab === 'report' ? (
          <CalculationBookView
            projectName={activeRecordName || `${result.locationLabel} 耐震設計計算書`}
            result={result}
            displayMode={input.spectrumDisplay}
            showBaseSpectrum={input.showBaseSpectrum}
            showIndividualFaults={input.showIndividualFaults}
            showEnvelope={input.showEnvelope}
            isDark={isDark}
          />
        ) : (
          <SavedRecordsView
            records={savedRecords}
            activeRecordId={activeRecordId}
            compareRecordId={compareRecordId}
            onLoadRecord={handleLoadRecord}
            onToggleCompare={handleToggleCompare}
            onDeleteRecord={handleDeleteRecord}
            onImportRecords={handleImportRecords}
          />
        )}
      </main>

      {/* Compact Mobile / Portrait Tablet Bottom Thumb Bar */}
      <nav className="no-print fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 pb-safe px-safe backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-950/95">
        <div className="grid h-16 grid-cols-3 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('spectrum')}
            className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              activeTab === 'spectrum'
                ? 'text-blue-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Activity className="h-5 w-5" />
            <span>反應譜</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              activeTab === 'report'
                ? 'text-blue-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FileText className="h-5 w-5" />
            <span>計算書</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              activeTab === 'saved'
                ? 'text-blue-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Database className="h-5 w-5" />
            <span>專案庫 ({savedRecords.length})</span>
          </button>
        </div>
      </nav>

      {/* Vs30 Multi-layer Soil Calculator Modal */}
      <Vs30Modal
        open={vs30ModalOpen}
        layers={soilLayers}
        onLayersChange={setSoilLayers}
        onApplySoilClass={(soilClass) => {
          setInput((prev) => ({ ...prev, soilType: soilClass }));
          showToast(`已依 Vs30 結果套用第${soilClass === 1 ? '一' : soilClass === 2 ? '二' : '三'}類地盤`);
        }}
        onClose={() => setVs30ModalOpen(false)}
      />

      {/* Save Project Modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSaveModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  儲存耐震分析專案至平板本機
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {result.locationLabel} · Vd = {result.Vd.toFixed(2)} tf · SDS = {result.Sds.toFixed(3)} g
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                aria-label="關閉儲存視窗"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  專案名稱
                </span>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="例如：西屯區商辦大樓耐震檢核"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  工程備註（選填）
                </span>
                <textarea
                  rows={3}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  placeholder="可記錄結構設計條件、基地地號或鑽探孔位..."
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {activeRecordId && (
                <button
                  type="button"
                  onClick={() => handleConfirmSave(true)}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  另存新專案
                </button>
              )}
              <button
                type="button"
                onClick={() => handleConfirmSave(false)}
                className="min-h-[44px] rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                {activeRecordId ? '更新此專案' : '儲存專案'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* R / Ra Structural Ductility Capacity Audit Guide Modal */}
      {rGuideModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="r-guide-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setRGuideModalOpen(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h3
                  id="r-guide-modal-title"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  R / Ra 韌性容量選取準則與結構系統對照（規範表 1-3 &amp; 2.9 節）
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  供結構技師快速覆核鋼構、RC、SRC、剪力牆與斜撐系統之 R 值選取依據與耐震意涵
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRGuideModalOpen(false)}
                aria-label="關閉 R/Ra 選取準則視窗"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="space-y-4 overflow-y-auto px-5 py-4 text-xs leading-relaxed">
              {/* Current Case Audit Strip */}
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 dark:border-sky-800/80 dark:bg-sky-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-blue-950 dark:text-sky-100">
                    本案目前採用系統：{result.structuralSystemLabel}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-blue-700 dark:text-sky-300">
                    R = {result.R.toFixed(2)} · Ra = {result.Ra.toFixed(3)} · Fu = {result.fuDbe.toFixed(3)} / FuM = {result.fuMce.toFixed(3)}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <span>
                    折減轉換：{result.isTaipei ? '臺北盆地 Ra = 1 + (R − 1) / 2.0' : '一般／近斷層 Ra = 1 + (R − 1) / 1.5'}
                  </span>
                  <span>
                    規範高度上限：{result.heightLimit !== null ? `${result.heightLimit} m（現值 ${result.buildingHeight.toFixed(1)} m${result.heightExceedsLimit ? ' · 已超限' : ' · 符合'}）` : '無高度限制'}
                  </span>
                </div>
              </div>

              {/* Physical Meaning of R and Ra */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    R：結構系統韌性容量（極限耐震消能）
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    衡量結構在<strong>最大考量地震（MCE）</strong>下進入非彈性塑鉸變形而不致崩塌之總體消能潛力。R 值越高代表容許較大地震力折減，但結構細部須符合對應之韌性配筋或接頭耐震規定。用於計算{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">FuM(R)</span> 與崩塌檢核{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">Vm</span>。
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Ra：容許韌性容量（設計地震修復界限）
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    於<strong>設計地震（DBE）</strong>下不應耗盡全數韌性，須保留安全餘裕以避免結構無法修復。規範對一般／近斷層折減係數採{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">1.5</span>，臺北盆地因長延時反覆振動效應從嚴採{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">2.0</span>，用於計算{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">Fu(Ra)</span> 與{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">V</span>。
                  </p>
                </div>
              </div>

              {/* Steel vs RC Comparison Table */}
              <div>
                <h4 className="mb-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  鋼構 vs. RC / SRC 常見結構系統 R 值選取準則對照（表 1-3）
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                      <tr className="border-b border-slate-200 dark:border-slate-800">
                        <th className="px-3 py-2 font-semibold">結構系統分類</th>
                        <th className="px-3 py-2 font-semibold">鋼構（SC）</th>
                        <th className="px-3 py-2 font-semibold">RC / SRC</th>
                        <th className="px-3 py-2 font-semibold">高度上限與稽核關鍵</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                      <tr>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          特殊抗彎矩構架（SMRF）
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-blue-700 dark:text-sky-400">
                          R = 4.8
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-blue-700 dark:text-sky-400">
                          R = 4.8
                        </td>
                        <td className="px-3 py-2">
                          無高度限制；RC 須滿足強柱弱梁與緊密箍筋耐震特別規定，鋼構須具耐震梁柱接頭與側向支撐。
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          部分勁度抗彎矩構架（IMRF）
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-blue-700 dark:text-sky-400">
                          R = 3.2
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-amber-700 dark:text-amber-400">
                          R = 2.8
                        </td>
                        <td className="px-3 py-2">
                          上限 12 m；未採特別耐震細部時，RC 脆性剪力／接頭破壞風險較鋼構高，故 R 值較低。
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          二元系統（SMRF＋剪力牆／斜撐）
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-blue-700 dark:text-sky-400">
                          R = 4.2～4.8
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-blue-700 dark:text-sky-400">
                          R = 4.8
                        </td>
                        <td className="px-3 py-2">
                          無高度限制；EBF／BRB／剪力牆二元系統可達 4.8（SCBF 為 4.2），抗彎矩構架須獨立承擔 ≥ 25% 設計地震力。
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          構架系統（剪力牆／斜撐）
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-blue-700 dark:text-sky-400">
                          R = 2.0～4.8
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-amber-700 dark:text-amber-400">
                          R = 3.6
                        </td>
                        <td className="px-3 py-2">
                          多數上限 50 m；鋼構 BRB 4.8、EBF 4.2、SCBF 3.6、普通同心斜撐受挫屈控制僅 2.0（上限 12 m）；RC 剪力牆 3.6。
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          承重牆系統
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400">
                          R = 2.4～3.2
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-amber-700 dark:text-amber-400">
                          R = 3.2
                        </td>
                        <td className="px-3 py-2">
                          RC 剪力牆配置邊界構架上限 50 m；輕構架剪力嵌版 3.2（12 m）／剪角斜撐 2.4（20 m），冗餘度較低。
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Structural Engineer Audit Tips */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  結構技師快速稽核要點
                </div>
                <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <li>
                    • <strong>雙向分別認定</strong>：若 X、Y 兩向採用不同抗震系統（例如一向抗彎矩構架、另一向含剪力牆），兩向應分別依表 1-3 選取 R 值與經驗週期公式。
                  </li>
                  <li>
                    • <strong>混合系統從嚴取小</strong>：立面上下層採不同結構系統時，除規範特別允許者外，整體結構 R 值應取較小值，避免高韌性折減導致低韌性樓層提前破壞。
                  </li>
                  <li>
                    • <strong>細部設計一致</strong>：取用高 R 值（如 R = 4.8）時，結構圖說須落實對應耐震細部（RC 特別耐震配筋、鋼構塑鉸區寬厚比與接頭強接設計），並留意 αy 搭配（極限設計法鋼構 1.2、RC 1.5、容許應力法 1.0）。
                  </li>
                </ul>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex justify-end border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRGuideModalOpen(false)}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                了解，關閉說明
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed right-4 bottom-20 z-40 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg md:bottom-5 dark:bg-slate-100 dark:text-slate-900"
        >
          {toast}
        </div>
      )}

      <AllowlistManagerModal
        open={allowlistModalOpen}
        onClose={() => setAllowlistModalOpen(false)}
        onToast={showToast}
      />

      <OfflineIndicator />
    </div>
  );
}
