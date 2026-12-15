import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CircleDot,
  FileDown,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  LineChart,
  Loader2,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  Sun,
  Table2,
  Trash2,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import { PipeCalcProcessPanel } from './components/PipeCalcProcessPanel';
import { PipeCoverCurveSvg, PipeTrenchCrossSectionSvg } from './components/PipeDiagrams';
import { PipeTheoryGuideView } from './components/PipeTheoryGuideView';
import {
  COMPACTOR_PRESETS,
  HOWARD_SOIL_TABLE,
  PIPE_LINING_OPTIONS,
  PIPE_SIZE_PRESETS,
  PIPE_STEEL_GRADES,
  SOIL_COMPACTION_LABELS,
  VEHICLE_PRESETS,
  createDefaultPipeInput,
} from './data/pipeCatalog';
import { runBuriedPipeAnalysis } from './engine/pipeEngine';
import {
  deletePipeRecord,
  listPipeRecords,
  loadPipeDraft,
  savePipeDraft,
  savePipeRecord,
} from './storage/pipeStorage';
import type {
  BuriedPipeInput,
  CompactorLoadMode,
  PipeLiningType,
  PipeSubTab,
  SavedPipeRecord,
} from './types/pipe';
import { exportPipeCsv, exportPipeWordReport } from './utils/pipeReportExport';

export interface PipeModuleProps {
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
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onRecordsChanged: (records: SavedPipeRecord[]) => void;
}

const NumField: React.FC<{
  label: string;
  unit?: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  hint?: string;
}> = ({ label, unit, value, step = 0.1, min = 0, max, onChange, hint }) => (
  <div>
    <div className="flex items-center justify-between mb-1">
      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
        {label}
      </label>
      {unit && (
        <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
          {unit}
        </span>
      )}
    </div>
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      value={Number.isFinite(value) ? value : 0}
      onChange={(e) => {
        const parsed = parseFloat(e.target.value);
        if (Number.isFinite(parsed)) onChange(parsed);
      }}
      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
    />
    {hint && (
      <p className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">{hint}</p>
    )}
  </div>
);

export const PipeModule: React.FC<PipeModuleProps> = ({
  isDark,
  onToggleDark,
  onBackHome,
  initialRecordId,
  onConsumeInitialRecord,
  versionInfo,
  onOpenVersionModal,
  onOpenContentAdmin,
  showToast,
  onRecordsChanged,
}) => {
  const { user, isAdmin, signOut } = useAuth();

  const [input, setInput] = useState<BuriedPipeInput>(() => {
    const draft = loadPipeDraft();
    return draft ? { ...createDefaultPipeInput(), ...draft } : createDefaultPipeInput();
  });
  const [activeTab, setActiveTab] = useState<PipeSubTab>('analysis');
  const [sectionView, setSectionView] = useState<'both' | 'case1' | 'case2'>('both');
  const [showHowardPicker, setShowHowardPicker] = useState(false);
  const [records, setRecords] = useState<SavedPipeRecord[]>(() => listPipeRecords());
  const [exportingWord, setExportingWord] = useState(false);

  // 載入從首頁點選的已存專案
  useEffect(() => {
    if (!initialRecordId) return;
    const found = listPipeRecords().find((r) => r.id === initialRecordId);
    if (found) {
      setInput({ ...createDefaultPipeInput(), ...found.input });
      setActiveTab('analysis');
      showToast(`已載入埋地鋼管專案「${found.name}」`, 'success');
    }
    onConsumeInitialRecord();
  }, [initialRecordId, onConsumeInitialRecord, showToast]);

  // 自動寫入草稿
  useEffect(() => {
    savePipeDraft(input);
  }, [input]);

  const result = useMemo(() => runBuriedPipeAnalysis(input), [input]);

  const patchInput = (partial: Partial<BuriedPipeInput>) => {
    setInput((prev) => ({ ...prev, ...partial }));
  };

  const handleApplyPipePreset = (presetId: string) => {
    const preset = PIPE_SIZE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    patchInput({
      diameterMm: preset.diameterMm,
      thicknessMm: preset.thicknessMm,
    });
  };

  const handleApplySteelGrade = (gradeId: string) => {
    const grade = PIPE_STEEL_GRADES.find((g) => g.id === gradeId);
    if (!grade) return;
    patchInput({
      steelGradeId: grade.id,
      yieldStrengthMpa: grade.yieldStrengthMpa,
      elasticModulusMpa: grade.elasticModulusMpa,
    });
  };

  const handleApplyCompactorPreset = (presetId: string) => {
    const preset = COMPACTOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    patchInput({
      compactorPresetId: preset.id,
      compactorLoadMode: preset.loadMode,
      compactorStaticKN: preset.staticKN,
      compactorImpactFactor: preset.impactFactor,
      compactorCentrifugalKN: preset.centrifugalKN,
      compactorWidthM: preset.widthM,
      compactorLengthM: preset.lengthM,
      stressSpreadAlpha1: preset.alpha1,
    });
  };

  const handleApplyVehiclePreset = (presetId: string) => {
    const preset = VEHICLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    patchInput({
      vehiclePresetId: preset.id,
      wheelLoadKN: preset.wheelLoadKN,
      tireWidthM: preset.tireWidthM,
      tireLengthM: preset.tireLengthM,
      wheelSpacingM: preset.wheelSpacingM,
      lldf: preset.lldf,
    });
  };

  const handleResetBenchmark = () => {
    setInput(createDefaultPipeInput());
    showToast('已重設為規範第五章 DN1200 基準計算範例', 'info');
  };

  const handleSaveRecord = () => {
    const now = Date.now();
    const recordName = input.projectName.trim() || `埋地鋼管 DN${input.diameterMm}`;
    const newRecord: SavedPipeRecord = {
      id: `pipe_${now}`,
      name: recordName,
      savedAt: new Date(now).toLocaleString('zh-TW', { hour12: false }),
      updatedAt: now,
      input: { ...input, projectName: recordName },
      summary: {
        diameterMm: input.diameterMm,
        thicknessMm: input.thicknessMm,
        coverDepth1M: input.coverDepth1M,
        coverDepth2M: input.coverDepth2M,
        case1DeflectionPct: result.case1.deflectionPct,
        case2DeflectionPct: result.case2.deflectionPct,
        allowableDeflectionPct: result.shared.allowableDeflectionPct,
        minSafeCoverM: result.minCover.minSafeCoverStep01M,
        overallPass: result.overallPass,
      },
    };
    const next = savePipeRecord(newRecord);
    setRecords(next);
    onRecordsChanged(next);
    if (user) {
      void logUsageEvent({
        action: 'save_record',
        moduleId: 'pipe',
        detail: `${recordName} (DN${input.diameterMm}×t${input.thicknessMm})`,
      });
    }
    showToast(`已儲存專案「${recordName}」`, 'success');
  };

  const handleDeleteRecord = (id: string) => {
    const next = deletePipeRecord(id);
    setRecords(next);
    onRecordsChanged(next);
    showToast('已刪除專案紀錄', 'info');
  };

  const handleLoadRecord = (rec: SavedPipeRecord) => {
    setInput({ ...createDefaultPipeInput(), ...rec.input });
    setActiveTab('analysis');
    showToast(`已載入專案「${rec.name}」`, 'success');
  };

  const handleExportWord = async () => {
    if (exportingWord) return;
    setExportingWord(true);
    try {
      await exportPipeWordReport(input, result);
      if (user) {
        void logUsageEvent({
          action: 'export_word',
          moduleId: 'pipe',
          detail: `${input.projectName} Word 計算書`,
        });
      }
      showToast('已匯出埋地鋼管雙工況 Word 計算書', 'success');
    } catch {
      showToast('匯出 Word 計算書失敗，請稍後再試', 'error');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportCsv = () => {
    exportPipeCsv(input, result);
    if (user) {
      void logUsageEvent({
        action: 'export_csv',
        moduleId: 'pipe',
        detail: `${input.projectName} CSV 檢核表`,
      });
    }
    showToast('已匯出埋地鋼管檢核與敏感度曲線 CSV', 'success');
  };

  const { shared, case1, case2, minCover } = result;

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 dark:bg-[#090c10] text-slate-900 dark:text-slate-100">
      {/* 48px CAD Workstation Header */}
      <header className="sticky top-0 z-30 h-12 border-b border-slate-200 dark:border-[#212c3d] bg-white/95 dark:bg-[#0f141c]/95 backdrop-blur px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border border-slate-200 dark:border-[#212c3d] hover:bg-slate-100 dark:hover:bg-[#151c27] text-slate-700 dark:text-slate-200 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">工程首頁</span>
          </button>

          <div className="h-5 w-px bg-slate-200 dark:bg-[#212c3d] shrink-0" />

          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded bg-blue-600/10 dark:bg-sky-500/15 border border-blue-600/30 dark:border-sky-400/30 text-[11px] font-mono font-bold text-blue-700 dark:text-sky-400 shrink-0">
              08
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate text-slate-900 dark:text-slate-100">
                埋地鋼管雙工況變形與結構檢核
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate hidden md:block">
                AWWA M11 · AASHTO LRFD · Modified Iowa &amp; Ring Buckling
              </div>
            </div>
          </div>
        </div>

        {/* Sub-view Navigation */}
        <nav className="hidden lg:flex items-center gap-1 bg-slate-100 dark:bg-[#090c10] p-1 rounded border border-slate-200 dark:border-[#212c3d]">
          {[
            { id: 'analysis' as PipeSubTab, label: '雙工況檢核', icon: CircleDot },
            { id: 'curves' as PipeSubTab, label: '覆土敏感度曲線', icon: LineChart },
            { id: 'theory' as PipeSubTab, label: '理論與 E\' 查表', icon: BookOpen },
            { id: 'saved' as PipeSubTab, label: `已存專案 (${records.length})`, icon: FolderOpen },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#151c27] text-blue-700 dark:text-sky-400 shadow-xs border border-slate-200 dark:border-[#2a384e]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Action Toolbar */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleSaveRecord}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            title="儲存目前埋地鋼管專案"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">儲存</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportWord()}
            disabled={exportingWord}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#151c27] hover:bg-slate-50 dark:hover:bg-[#1d2736] text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
            title="匯出 Word (.docx) 計算書"
          >
            {exportingWord ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline">Word 計算書</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#151c27] hover:bg-slate-50 dark:hover:bg-[#1d2736] text-slate-700 dark:text-slate-200 transition-colors"
            title="匯出 CSV 檢核表與覆土曲線"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">CSV</span>
          </button>

          <button
            type="button"
            onClick={handleResetBenchmark}
            className="p-1.5 rounded border border-slate-200 dark:border-[#212c3d] hover:bg-slate-100 dark:hover:bg-[#151c27] text-slate-600 dark:text-slate-300"
            title="重設為規範第五章 DN1200 基準範例"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleDark}
            className="p-1.5 rounded border border-slate-200 dark:border-[#212c3d] hover:bg-slate-100 dark:hover:bg-[#151c27] text-slate-600 dark:text-slate-300"
            title={isDark ? '切換為淺色主題' : '切換為深色主題'}
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onOpenVersionModal}
            className="hidden 2xl:inline-flex items-center px-2 py-1 rounded text-[11px] font-mono border border-slate-200 dark:border-[#212c3d] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            {versionInfo.currentVersion}
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => onOpenContentAdmin('modules')}
              className="p-1.5 rounded border border-slate-200 dark:border-[#212c3d] hover:bg-slate-100 dark:hover:bg-[#151c27] text-slate-600 dark:text-slate-300"
              title="管理平台設定"
            >
              <Shield className="w-3.5 h-3.5" />
            </button>
          )}

          {user && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="p-1.5 rounded border border-slate-200 dark:border-[#212c3d] hover:bg-slate-100 dark:hover:bg-[#151c27] text-slate-600 dark:text-slate-300"
              title="登出"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Mobile Sub-view Tabs */}
      <div className="flex lg:hidden items-center gap-1 overflow-x-auto px-3 py-1.5 border-b border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c]">
        {[
          { id: 'analysis' as PipeSubTab, label: '雙工況檢核' },
          { id: 'curves' as PipeSubTab, label: '覆土敏感度曲線' },
          { id: 'theory' as PipeSubTab, label: '理論與 E\' 查表' },
          { id: 'saved' as PipeSubTab, label: `已存專案 (${records.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-[#151c27]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Asymmetric Split Engineering Workstation */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Parameter Dock */}
        <aside className="w-full lg:w-[372px] xl:w-[392px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] lg:h-[calc(100vh-3rem)] lg:overflow-y-auto">
          <div className="p-3.5 space-y-4">
            {/* 專案名稱 */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                專案／管線區段名稱
              </label>
              <input
                type="text"
                value={input.projectName}
                onChange={(e) => patchInput({ projectName: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#2a384e] bg-slate-50 dark:bg-[#0b1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                placeholder="例如：主幹線 DN1200 明挖埋設段"
              />
            </div>

            {/* 區塊 1：共用鋼管幾何與內襯 */}
            <section className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#212c3d]">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                  1. 鋼管幾何、材料與襯裡
                </h2>
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded border ${
                    shared.peakingRisk
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                      : 'bg-slate-50 dark:bg-[#151c27] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#212c3d]'
                  }`}
                >
                  D/t = {shared.dOverT.toFixed(1)}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  常用管徑快選
                </label>
                <select
                  value={
                    PIPE_SIZE_PRESETS.find(
                      (p) => p.diameterMm === input.diameterMm && p.thicknessMm === input.thicknessMm
                    )?.id ?? ''
                  }
                  onChange={(e) => handleApplyPipePreset(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018] text-slate-900 dark:text-slate-100"
                >
                  <option value="">自訂鋼管尺寸</option>
                  {PIPE_SIZE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}（{p.note}）
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="平均管徑 D"
                  unit="mm"
                  value={input.diameterMm}
                  step={50}
                  min={100}
                  onChange={(v) => patchInput({ diameterMm: v })}
                />
                <NumField
                  label="鋼管壁厚 t"
                  unit="mm"
                  value={input.thicknessMm}
                  step={0.5}
                  min={2}
                  onChange={(v) => patchInput({ thicknessMm: v })}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  鋼材規範等級
                </label>
                <select
                  value={input.steelGradeId}
                  onChange={(e) => handleApplySteelGrade(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018] text-slate-900 dark:text-slate-100"
                >
                  <optgroup label="CNS / JIS 結構用鋼管">
                    {PIPE_STEEL_GRADES.filter((g) => g.standard === 'CNS / JIS').map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}（σy = {g.yieldStrengthMpa} MPa）
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="API 5L / ISO 3183 全系列管線鋼管">
                    {PIPE_STEEL_GRADES.filter((g) => g.standard === 'API 5L').map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}（σy = {g.yieldStrengthMpa} MPa）
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="彈性模數 E"
                  unit="MPa"
                  value={input.elasticModulusMpa}
                  step={1000}
                  min={10000}
                  onChange={(v) => patchInput({ elasticModulusMpa: v })}
                />
                <NumField
                  label="降伏強度 σy"
                  unit="MPa"
                  value={input.yieldStrengthMpa}
                  step={5}
                  min={100}
                  onChange={(v) => patchInput({ yieldStrengthMpa: v })}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  襯裡與塗層型式（決定允許變形率 [Δx/D]）
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {PIPE_LINING_OPTIONS.map((opt) => {
                    const active = input.liningType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchInput({ liningType: opt.id as PipeLiningType })}
                        className={`px-2 py-1.5 rounded text-[11px] font-medium text-left border transition-colors ${
                          active
                            ? 'bg-blue-50 dark:bg-sky-950/50 border-blue-500 dark:border-sky-400 text-blue-700 dark:text-sky-300'
                            : 'bg-slate-50 dark:bg-[#0b1018] border-slate-200 dark:border-[#212c3d] text-slate-600 dark:text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
                {input.liningType === 'custom' && (
                  <div className="mt-2">
                    <NumField
                      label="自訂允許變形率 [Δx/D]"
                      unit="%"
                      value={input.customAllowableDeflectionPct}
                      step={0.5}
                      min={0.5}
                      max={10}
                      onChange={(v) => patchInput({ customAllowableDeflectionPct: v })}
                    />
                  </div>
                )}
              </div>
            </section>

            {/* 區塊 2：共用土壤、地下水與安全係數 */}
            <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-[#212c3d]">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  2. 回填土質、地下水與安全係數
                </h2>
                <button
                  type="button"
                  onClick={() => setShowHowardPicker((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-sky-400 hover:underline"
                >
                  <Table2 className="w-3 h-3" />
                  {showHowardPicker ? '收合查表' : 'Howard E\' 查表'}
                </button>
              </div>

              {showHowardPicker && (
                <div className="p-2 rounded border border-blue-200 dark:border-sky-800/60 bg-blue-50/40 dark:bg-sky-950/20 space-y-1.5">
                  <div className="text-[10px] font-semibold text-blue-700 dark:text-sky-300">
                    點選土質與壓實度快速套用管側反力模數 E&apos; (MPa)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[10px] font-mono">
                      <thead>
                        <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#212c3d]">
                          <th className="text-left py-1 pr-1 font-sans">土質</th>
                          {SOIL_COMPACTION_LABELS.map((c) => (
                            <th key={c.id} className="text-center py-1 px-0.5 font-sans">
                              {c.shortLabel}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-[#212c3d]">
                        {HOWARD_SOIL_TABLE.map((row) => (
                          <tr key={row.id}>
                            <td className="py-1 pr-1 font-sans text-slate-700 dark:text-slate-300">
                              {row.uscs}
                            </td>
                            {SOIL_COMPACTION_LABELS.map((c) => {
                              const val = row.valuesMpa[c.id];
                              const isSelected = Math.abs(input.soilReactionModulusMpa - val) < 0.05;
                              return (
                                <td key={c.id} className="text-center py-0.5 px-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      patchInput({ soilReactionModulusMpa: val });
                                      showToast(`已套用 E' = ${val} MPa (${row.name} · ${c.label})`, 'info');
                                    }}
                                    className={`w-full py-0.5 rounded tabular-nums ${
                                      isSelected
                                        ? 'bg-blue-600 text-white font-bold'
                                        : 'hover:bg-blue-100 dark:hover:bg-sky-900/50 text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    {val}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="回填土單位重 γ"
                  unit="kN/m³"
                  value={input.soilUnitWeightKNm3}
                  step={0.5}
                  min={10}
                  max={26}
                  onChange={(v) => patchInput({ soilUnitWeightKNm3: v })}
                />
                <NumField
                  label="土體反力模數 E'"
                  unit="MPa"
                  value={input.soilReactionModulusMpa}
                  step={0.5}
                  min={0.3}
                  max={50}
                  onChange={(v) => patchInput({ soilReactionModulusMpa: v })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="墊層係數 K"
                  unit="0.083~0.11"
                  value={input.beddingConstantK}
                  step={0.005}
                  min={0.08}
                  max={0.12}
                  onChange={(v) => patchInput({ beddingConstantK: v })}
                />
                <NumField
                  label="管頂地下水位 hw"
                  unit="m"
                  value={input.groundwaterHeightM}
                  step={0.1}
                  min={0}
                  max={20}
                  onChange={(v) => patchInput({ groundwaterHeightM: v })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="屈服安全係數 FSy"
                  value={input.fsYield}
                  step={0.1}
                  min={1.0}
                  max={5.0}
                  onChange={(v) => patchInput({ fsYield: v })}
                />
                <NumField
                  label="挫屈安全係數 FSb"
                  value={input.fsBuckling}
                  step={0.1}
                  min={1.0}
                  max={5.0}
                  onChange={(v) => patchInput({ fsBuckling: v })}
                />
              </div>
            </section>

            {/* 區塊 3：工況一（施工回填夯實階段） */}
            <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-[#212c3d]">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
                  <Wrench className="w-3.5 h-3.5" />
                  3. 工況一：施工回填夯實階段
                </h2>
                <span
                  className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                    case1.overallPass
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  {case1.overallPass ? 'OK' : 'NG'}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    臨時最小覆土厚度 H1 (m)
                  </label>
                  {minCover.minSafeCoverStep01M !== null &&
                    input.coverDepth1M < minCover.minSafeCoverStep01M && (
                      <button
                        type="button"
                        onClick={() =>
                          patchInput({ coverDepth1M: minCover.minSafeCoverStep01M ?? 0.5 })
                        }
                        className="text-[10px] font-mono font-semibold text-amber-700 dark:text-amber-300 hover:underline"
                      >
                        套用 Hmin={minCover.minSafeCoverStep01M.toFixed(1)}m
                      </button>
                    )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0.2}
                    max={3.0}
                    step={0.05}
                    value={Math.min(3.0, Math.max(0.2, input.coverDepth1M))}
                    onChange={(e) => patchInput({ coverDepth1M: parseFloat(e.target.value) })}
                    className="flex-1 accent-amber-500"
                  />
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={10}
                    value={input.coverDepth1M}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) patchInput({ coverDepth1M: v });
                    }}
                    className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  夯實機具預設組
                </label>
                <select
                  value={input.compactorPresetId}
                  onChange={(e) => handleApplyCompactorPreset(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018] text-slate-900 dark:text-slate-100"
                >
                  {COMPACTOR_PRESETS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {[
                  { id: 'vibratory' as CompactorLoadMode, label: '振動 F×If' },
                  { id: 'static' as CompactorLoadMode, label: '靜壓 F' },
                  { id: 'centrifugal' as CompactorLoadMode, label: '靜重+激振' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => patchInput({ compactorLoadMode: m.id })}
                    className={`py-1 rounded text-[11px] font-medium border transition-colors ${
                      input.compactorLoadMode === m.id
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-50 dark:bg-[#0b1018] border-slate-200 dark:border-[#212c3d] text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="機具靜重 F_static"
                  unit="kN"
                  value={input.compactorStaticKN}
                  step={5}
                  min={0.5}
                  onChange={(v) => patchInput({ compactorStaticKN: v })}
                />
                {input.compactorLoadMode === 'vibratory' ? (
                  <NumField
                    label="振動衝擊係數 If"
                    unit="1.5~2.0"
                    value={input.compactorImpactFactor}
                    step={0.1}
                    min={1.0}
                    max={3.0}
                    onChange={(v) => patchInput({ compactorImpactFactor: v })}
                  />
                ) : input.compactorLoadMode === 'centrifugal' ? (
                  <NumField
                    label="額定激振力"
                    unit="kN"
                    value={input.compactorCentrifugalKN}
                    step={5}
                    min={0}
                    onChange={(v) => patchInput({ compactorCentrifugalKN: v })}
                  />
                ) : (
                  <div className="flex flex-col justify-end pb-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    等效 F1 = {case1.effectiveForceKN.toFixed(1)} kN
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="接地寬度 B1"
                  unit="m"
                  value={input.compactorWidthM}
                  step={0.1}
                  min={0.1}
                  onChange={(v) => patchInput({ compactorWidthM: v })}
                />
                <NumField
                  label="接地長度 L1"
                  unit="m"
                  value={input.compactorLengthM}
                  step={0.05}
                  min={0.1}
                  onChange={(v) => patchInput({ compactorLengthM: v })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="擴散係數 α1"
                  unit="1.0~1.15"
                  value={input.stressSpreadAlpha1}
                  step={0.05}
                  min={0.5}
                  max={2.0}
                  onChange={(v) => patchInput({ stressSpreadAlpha1: v })}
                />
                <NumField
                  label="短期滯後 DL1"
                  unit="通常 1.0"
                  value={input.deflectionLag1}
                  step={0.05}
                  min={1.0}
                  max={1.5}
                  onChange={(v) => patchInput({ deflectionLag1: v })}
                />
              </div>
            </section>

            {/* 區塊 4：工況二（完工通車車輛經過階段） */}
            <section className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-[#212c3d]">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-blue-700 dark:text-sky-400">
                  <Truck className="w-3.5 h-3.5" />
                  4. 工況二：完工通車車輛階段
                </h2>
                <span
                  className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                    case2.overallPass
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  {case2.overallPass ? 'OK' : 'NG'}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    最終設計覆土深度 H2 (m)
                  </label>
                  <span className="text-[10px] font-mono text-slate-400">
                    IM = {case2.impactFactorPct.toFixed(1)}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0.3}
                    max={4.5}
                    step={0.05}
                    value={Math.min(4.5, Math.max(0.3, input.coverDepth2M))}
                    onChange={(e) => patchInput({ coverDepth2M: parseFloat(e.target.value) })}
                    className="flex-1 accent-blue-600"
                  />
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={15}
                    value={input.coverDepth2M}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) patchInput({ coverDepth2M: v });
                    }}
                    className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  設計車輛載重預設（AASHTO LRFD）
                </label>
                <select
                  value={input.vehiclePresetId}
                  onChange={(e) => handleApplyVehiclePreset(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#2a384e] bg-white dark:bg-[#0b1018] text-slate-900 dark:text-slate-100"
                >
                  {VEHICLE_PRESETS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="單側雙輪組重 Pw"
                  unit="kN"
                  value={input.wheelLoadKN}
                  step={2.5}
                  min={5}
                  onChange={(v) => patchInput({ wheelLoadKN: v })}
                />
                <NumField
                  label="左右輪中心距 Sw"
                  unit="m"
                  value={input.wheelSpacingM}
                  step={0.05}
                  min={0.5}
                  onChange={(v) => patchInput({ wheelSpacingM: v })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="輪胎接地寬 b0"
                  unit="m"
                  value={input.tireWidthM}
                  step={0.01}
                  min={0.1}
                  onChange={(v) => patchInput({ tireWidthM: v })}
                />
                <NumField
                  label="輪胎接地長 l0"
                  unit="m"
                  value={input.tireLengthM}
                  step={0.01}
                  min={0.1}
                  onChange={(v) => patchInput({ tireLengthM: v })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <NumField
                  label="擴散係數 LLDF"
                  unit="1.0~1.15"
                  value={input.lldf}
                  step={0.05}
                  min={0.5}
                  max={2.0}
                  onChange={(v) => patchInput({ lldf: v })}
                />
                <NumField
                  label="長期滯後 DL2"
                  unit="1.0~1.5"
                  value={input.deflectionLag2}
                  step={0.05}
                  min={1.0}
                  max={2.0}
                  onChange={(v) => patchInput({ deflectionLag2: v })}
                />
              </div>
            </section>
          </div>
        </aside>

        {/* Right Engineering Console */}
        <main className="flex-1 min-w-0 p-4 space-y-4 lg:h-[calc(100vh-3rem)] lg:overflow-y-auto">
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {/* Card 1: Overall Verdict */}
            <div className="p-3 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                雙工況綜合結構判定
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                {result.overallPass ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
                )}
                <span
                  className={`text-lg font-mono font-bold ${
                    result.overallPass
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {result.overallPass ? 'ALL OK' : 'CHECK NG'}
                </span>
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                控制工況：{result.governingCase === 'case1' ? '工況一夯實' : '工況二通車'} · Max{' '}
                {(result.maxUtilization * 100).toFixed(1)}%
              </div>
            </div>

            {/* Card 2: Max Deflection */}
            <div className="p-3 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                最大徑向變形率 Δx / D
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span
                  className={`text-lg font-bold ${
                    result.maxDeflectionPct <= shared.allowableDeflectionPct
                      ? 'text-blue-700 dark:text-sky-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {result.maxDeflectionPct.toFixed(3)}%
                </span>
                <span className="text-xs text-slate-400">
                  / {shared.allowableDeflectionPct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                工況一 {case1.deflectionMm.toFixed(2)}mm · 工況二 {case2.deflectionMm.toFixed(2)}mm
              </div>
            </div>

            {/* Card 3: Minimum Safe Cover Hmin */}
            <div className="p-3 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                夯實最小安全覆土 Hmin
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span
                  className={`text-lg font-bold ${
                    minCover.currentCoverSufficient
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {minCover.minSafeCoverStep01M !== null
                    ? `${minCover.minSafeCoverStep01M.toFixed(1)} m`
                    : '> 6.0 m'}
                </span>
                {minCover.minSafeCoverPreciseM !== null && (
                  <span className="text-[11px] text-slate-400">
                    (細算 {minCover.minSafeCoverPreciseM.toFixed(2)}m)
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                現行 H1 = {case1.coverDepthM.toFixed(2)} m{' '}
                {minCover.currentCoverSufficient ? '≥ Hmin' : '< Hmin'}
              </div>
            </div>

            {/* Card 4: Stiffness & Peaking */}
            <div className="p-3 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                管土總剛度 S_total &amp; Peaking
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {shared.totalStiffnessKpa.toFixed(1)}
                </span>
                <span className="text-xs text-slate-400">kPa</span>
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                管 {shared.pipeStiffnessKpa.toFixed(0)} + 土 {shared.soilStiffnessKpa.toFixed(0)} · D/t{' '}
                <span className={shared.peakingRisk ? 'text-amber-600 dark:text-amber-400 font-bold' : ''}>
                  {shared.dOverT.toFixed(0)}
                </span>
              </div>
            </div>
          </div>

          {/* Engineering Warnings & Advisories */}
          {result.warnings.length > 0 && (
            <div className="p-3 rounded border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/25 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                工程施工與檢核警示 ({result.warnings.length})
              </div>
              <ul className="space-y-1 text-xs text-amber-900 dark:text-amber-200/90 list-disc pl-5">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* TAB 1: 雙工況檢核主視圖 */}
          {activeTab === 'analysis' && (
            <div className="space-y-4">
              {/* CAD Cross-Section Visualization */}
              <section className="rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#151c27]">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    明挖鋼管埋設斷面、應力擴散與誇張變形示意圖
                  </span>
                  <div className="flex items-center gap-1 text-[11px]">
                    {[
                      { id: 'both' as const, label: '雙工況並排' },
                      { id: 'case1' as const, label: '工況一夯實' },
                      { id: 'case2' as const, label: '工況二通車' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSectionView(opt.id)}
                        className={`px-2 py-0.5 rounded font-medium border transition-colors ${
                          sectionView === opt.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-[#0b1018] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2a384e]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="p-3">
                  <PipeTrenchCrossSectionSvg
                    input={input}
                    result={result}
                    activeView={sectionView}
                    isDark={isDark}
                  />
                </div>
              </section>

              {/* Dual-Case Summary Comparison Table */}
              <section className="rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#151c27] flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    雙工況檢核結果對照彙整表
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    DN{input.diameterMm} × t{input.thicknessMm} mm · E&apos;={input.soilReactionModulusMpa} MPa
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 dark:bg-[#0b1018] border-b border-slate-200 dark:border-[#212c3d] text-slate-600 dark:text-slate-300">
                        <th className="text-left py-2 px-3 font-semibold">檢核項目</th>
                        <th className="text-right py-2 px-3 font-semibold text-amber-700 dark:text-amber-400">
                          工況一：回填夯實 (H1={case1.coverDepthM.toFixed(2)}m)
                        </th>
                        <th className="text-right py-2 px-3 font-semibold text-blue-700 dark:text-sky-400">
                          工況二：完工通車 (H2={case2.coverDepthM.toFixed(2)}m)
                        </th>
                        <th className="text-right py-2 px-3 font-semibold">允許限值</th>
                        <th className="text-center py-2 px-3 font-semibold">綜合判定</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d] font-mono tabular-nums">
                      <tr>
                        <td className="py-2 px-3 font-sans text-slate-700 dark:text-slate-300">覆土靜載重 Pd</td>
                        <td className="py-2 px-3 text-right">{case1.deadLoadKpa.toFixed(2)} kPa</td>
                        <td className="py-2 px-3 text-right">{case2.deadLoadKpa.toFixed(2)} kPa</td>
                        <td className="py-2 px-3 text-right text-slate-400">—</td>
                        <td className="py-2 px-3 text-center text-slate-400">—</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans text-slate-700 dark:text-slate-300">活載重壓力 PL</td>
                        <td className="py-2 px-3 text-right">{case1.liveLoadKpa.toFixed(2)} kPa</td>
                        <td className="py-2 px-3 text-right">
                          {case2.liveLoadKpa.toFixed(2)} kPa
                          <span className="ml-1 text-[10px] font-sans text-slate-400">
                            ({case2.isOverlapping ? '重疊' : '獨立'})
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right text-slate-400">—</td>
                        <td className="py-2 px-3 text-center text-slate-400">—</td>
                      </tr>
                      <tr className="bg-slate-50/40 dark:bg-[#151c27]/40 font-semibold">
                        <td className="py-2 px-3 font-sans text-slate-800 dark:text-slate-100">管頂總垂直壓力 P_total</td>
                        <td className="py-2 px-3 text-right">{case1.totalPressureKpa.toFixed(2)} kPa</td>
                        <td className="py-2 px-3 text-right">{case2.totalPressureKpa.toFixed(2)} kPa</td>
                        <td className="py-2 px-3 text-right text-slate-400">—</td>
                        <td className="py-2 px-3 text-center text-slate-400">—</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans font-semibold text-slate-800 dark:text-slate-100">
                          徑向變形率 Δx / D
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${case1.deflectionPass ? '' : 'text-red-600 dark:text-red-400'}`}>
                          {case1.deflectionPct.toFixed(3)}% ({case1.deflectionMm.toFixed(2)} mm)
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${case2.deflectionPass ? '' : 'text-red-600 dark:text-red-400'}`}>
                          {case2.deflectionPct.toFixed(3)}% ({case2.deflectionMm.toFixed(2)} mm)
                        </td>
                        <td className="py-2 px-3 text-right">≤ {shared.allowableDeflectionPct.toFixed(2)}%</td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                              case1.deflectionPass && case2.deflectionPass
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {case1.deflectionPass && case2.deflectionPass ? 'OK' : 'NG'}
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans font-semibold text-slate-800 dark:text-slate-100">
                          管壁環向壓應力 σ
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${case1.hoopStressPass ? '' : 'text-red-600 dark:text-red-400'}`}>
                          {case1.hoopStressMpa.toFixed(2)} MPa
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${case2.hoopStressPass ? '' : 'text-red-600 dark:text-red-400'}`}>
                          {case2.hoopStressMpa.toFixed(2)} MPa
                        </td>
                        <td className="py-2 px-3 text-right">≤ {shared.allowableStressMpa.toFixed(2)} MPa</td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                              case1.hoopStressPass && case2.hoopStressPass
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {case1.hoopStressPass && case2.hoopStressPass ? 'OK' : 'NG'}
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans font-semibold text-slate-800 dark:text-slate-100">
                          允許環向挫屈壓力 qa
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${case1.bucklingPass ? '' : 'text-red-600 dark:text-red-400'}`}>
                          {case1.allowableBucklingKpa.toFixed(2)} kPa
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${case2.bucklingPass ? '' : 'text-red-600 dark:text-red-400'}`}>
                          {case2.allowableBucklingKpa.toFixed(2)} kPa
                        </td>
                        <td className="py-2 px-3 text-right">qa ≥ P_total</td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                              case1.bucklingPass && case2.bucklingPass
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {case1.bucklingPass && case2.bucklingPass ? 'OK' : 'NG'}
                          </span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Step-by-Step Engineering Calculation Process */}
              <PipeCalcProcessPanel input={input} result={result} />
            </div>
          )}

          {/* TAB 2: 覆土深度敏感度曲線 */}
          {activeTab === 'curves' && (
            <div className="space-y-4">
              <PipeCoverCurveSvg input={input} result={result} isDark={isDark} />

              <section className="rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#151c27] flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    各覆土深度雙工況試算明細表（間距 0.2 m 節錄）
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    最小安全覆土 Hmin = {minCover.minSafeCoverStep01M !== null ? `${minCover.minSafeCoverStep01M.toFixed(1)} m` : '未收斂'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono tabular-nums border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 dark:bg-[#0b1018] border-b border-slate-200 dark:border-[#212c3d] text-slate-600 dark:text-slate-300 font-sans">
                        <th className="py-2 px-3 text-left">覆土 H (m)</th>
                        <th className="py-2 px-3 text-right">工況一 Δx/D</th>
                        <th className="py-2 px-3 text-right">工況一 Ptot</th>
                        <th className="py-2 px-3 text-center">工況一</th>
                        <th className="py-2 px-3 text-right">工況二 Δx/D</th>
                        <th className="py-2 px-3 text-right">工況二 Ptot</th>
                        <th className="py-2 px-3 text-right">允許挫屈 qa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                      {result.curvePoints
                        .filter((_, idx) => idx % 2 === 0 || idx === result.curvePoints.length - 1)
                        .map((pt) => (
                          <tr
                            key={pt.coverDepthM}
                            className="hover:bg-slate-50/70 dark:hover:bg-[#151c27]/60"
                          >
                            <td className="py-1.5 px-3 font-bold">{pt.coverDepthM.toFixed(1)} m</td>
                            <td className="py-1.5 px-3 text-right">{pt.case1DeflectionPct.toFixed(3)}%</td>
                            <td className="py-1.5 px-3 text-right">{pt.case1TotalPressureKpa.toFixed(1)} kPa</td>
                            <td className="py-1.5 px-3 text-center">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  pt.case1Pass
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                                }`}
                              >
                                {pt.case1Pass ? 'OK' : 'NG'}
                              </span>
                            </td>
                            <td className="py-1.5 px-3 text-right">{pt.case2DeflectionPct.toFixed(3)}%</td>
                            <td className="py-1.5 px-3 text-right">{pt.case2TotalPressureKpa.toFixed(1)} kPa</td>
                            <td className="py-1.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
                              {pt.case1AllowableBucklingKpa.toFixed(1)} kPa
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: 理論與 Howard E' 查表 */}
          {activeTab === 'theory' && (
            <PipeTheoryGuideView
              onSelectSoilEPrime={(val) => {
                patchInput({ soilReactionModulusMpa: val });
                showToast(`已將管側回填土反力模數 E' 更新為 ${val} MPa`, 'success');
              }}
            />
          )}

          {/* TAB 4: 已存專案清單 */}
          {activeTab === 'saved' && (
            <section className="rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-[#212c3d] bg-slate-50 dark:bg-[#151c27] flex items-center justify-between">
                <div>
                  <h2 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    本機已存埋地鋼管專案 ({records.length})
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    專案紀錄儲存於瀏覽器本機，點選即可恢復完整參數與檢核結果
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveRecord}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Save className="w-3.5 h-3.5" />
                  儲存目前專案
                </button>
              </div>

              {records.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  尚無已存專案。請於上方點選「儲存目前專案」建立第一筆埋地鋼管計算紀錄。
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                  {records.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#151c27]/60"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {rec.name}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                              rec.summary.overallPass
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {rec.summary.overallPass ? 'OK' : 'NG'}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          DN{rec.summary.diameterMm}×t{rec.summary.thicknessMm}mm · H1={rec.summary.coverDepth1M}m ({rec.summary.case1DeflectionPct.toFixed(2)}%) · H2={rec.summary.coverDepth2M}m ({rec.summary.case2DeflectionPct.toFixed(2)}%) · {rec.savedAt}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleLoadRecord(rec)}
                          className="px-2.5 py-1 rounded text-xs font-medium border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50"
                        >
                          載入
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecord(rec.id)}
                          className="p-1.5 rounded border border-slate-200 dark:border-[#212c3d] text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                          title="刪除紀錄"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
};
