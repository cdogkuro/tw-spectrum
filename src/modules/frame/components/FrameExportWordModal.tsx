import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Eye, FileDown, FileText, Loader2, X } from 'lucide-react';
import type { FrameAnalysisResult, FrameSolutionMethod } from '../types/frame';
import type { TrussCastiglianoConfig } from '../engine/trussCastiglianoSolver';
import { logUsageEvent } from '../../../utils/usageLogger';
import {
  buildFrameWordPreview,
  exportFrameWordReport,
  FRAME_EXPORT_METHODS,
  type FrameWordPreviewResult,
} from '../utils/exportFrameWord';
import { FrameWordPreviewModal } from './FrameWordPreviewModal';

interface FrameExportWordModalProps {
  isOpen: boolean;
  onClose: () => void;
  result: FrameAnalysisResult;
  activeMethod: FrameSolutionMethod;
  castiglianoConfig?: TrussCastiglianoConfig;
  defaultTitle: string;
  onExportSuccess: (fileName: string) => void;
}

const DISPLACEMENT_METHOD_IDS: FrameSolutionMethod[] = [
  'slope_deflection',
  'moment_distribution',
  'direct_stiffness',
  'matrix_stiffness',
];

const FORCE_METHOD_IDS: FrameSolutionMethod[] = [
  'consistent_deformation',
  'least_work',
  'unit_load',
  'castigliano',
  'truss_castigliano',
];

const TRUSS_METHOD_IDS: FrameSolutionMethod[] = [
  'truss_joints',
  'truss_sections',
  'truss_loop',
];

export const FrameExportWordModal: React.FC<FrameExportWordModalProps> = ({
  isOpen,
  onClose,
  result,
  activeMethod,
  castiglianoConfig,
  defaultTitle,
  onExportSuccess,
}) => {
  const [selectedMethods, setSelectedMethods] = useState<FrameSolutionMethod[]>([activeMethod]);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [includeDiagrams, setIncludeDiagrams] = useState(true);
  const [includeSymmetry, setIncludeSymmetry] = useState(Boolean(result.symmetry?.isSymmetric));
  const [docTitle, setDocTitle] = useState(defaultTitle);
  const [exporting, setExporting] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] = useState<FrameWordPreviewResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedMethods([activeMethod]);
      setIncludeSummary(true);
      setIncludeDiagrams(true);
      setIncludeSymmetry(Boolean(result.symmetry?.isSymmetric));
      setDocTitle(defaultTitle || result.model.title || '平面結構學解答');
      setPreviewData(null);
      setLoadingPreview(false);
      setErrorMsg(null);
    }
  }, [isOpen, activeMethod, defaultTitle, result.model.title, result.symmetry?.isSymmetric]);

  if (!isOpen) return null;

  const activeMethodLabel =
    FRAME_EXPORT_METHODS.find((m) => m.id === activeMethod)?.label ?? '目前解法';

  const getMethodAvailability = (
    id: FrameSolutionMethod
  ): { applicable: boolean; note?: string } => {
    switch (id) {
      case 'slope_deflection':
        return { applicable: result.slopeDeflection.applicable };
      case 'moment_distribution':
        return { applicable: result.momentDistribution.applicable };
      case 'direct_stiffness':
        return { applicable: result.directStiffness.applicable };
      case 'matrix_stiffness':
        return { applicable: true };
      case 'consistent_deformation':
      case 'least_work':
      case 'unit_load':
      case 'castigliano': {
        if (result.forceEnergy.applicable) return { applicable: true };
        const hasSymFeasible = Boolean(
          result.symmetry?.isSymmetric &&
            (result.symmetry.symmetricHalf?.analysis.forceEnergy.applicable ||
              result.symmetry.antisymmetricHalf?.analysis.forceEnergy.applicable)
        );
        return {
          applicable: false,
          note: hasSymFeasible ? '自動附半結構解' : '靜不定度過高',
        };
      }
      case 'truss_joints':
        return {
          applicable: Boolean(result.truss?.applicable && result.truss.joints.applicable),
          note: !result.truss?.applicable ? '非純桁架' : result.truss.indeterminacy > 0 ? '靜不定' : undefined,
        };
      case 'truss_sections':
        return {
          applicable: Boolean(result.truss?.applicable && result.truss.sections.applicable),
          note: !result.truss?.applicable ? '非純桁架' : result.truss.indeterminacy > 0 ? '靜不定' : undefined,
        };
      case 'truss_loop':
        return {
          applicable: Boolean(result.truss?.applicable && result.truss.loop.applicable),
          note: !result.truss?.applicable ? '非純桁架' : undefined,
        };
      case 'truss_castigliano':
        if (result.truss?.applicable) {
          return {
            applicable: result.truss.indeterminacy > 0,
            note: result.truss.indeterminacy <= 0 ? '靜定無贅力' : undefined,
          };
        }
        return {
          applicable: Boolean(result.forceEnergy.applicable && result.forceEnergy.indeterminacy > 0),
          note: !result.forceEnergy.applicable
            ? '靜不定度過高'
            : result.forceEnergy.indeterminacy <= 0
              ? '靜定無贅力'
              : undefined,
        };
    }
  };

  const toggleMethod = (id: FrameSolutionMethod) => {
    setErrorMsg(null);
    setSelectedMethods((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const buildExportPayload = () => {
    const orderedMethods = FRAME_EXPORT_METHODS.map((m) => m.id).filter((id) =>
      selectedMethods.includes(id)
    );
    return {
      result,
      selectedMethods: orderedMethods,
      includeSummary,
      includeSymmetry: includeSymmetry && Boolean(result.symmetry?.isSymmetric),
      includeDiagrams,
      castiglianoConfig,
      documentTitle: docTitle.trim() || defaultTitle,
    };
  };

  const handleOpenPreview = async () => {
    if (selectedMethods.length === 0 && !includeSummary) {
      setErrorMsg('請至少勾選一種解答方法，或勾選包含分析總表。');
      return;
    }
    setLoadingPreview(true);
    setErrorMsg(null);
    try {
      const preview = await buildFrameWordPreview(buildExportPayload());
      setPreviewData(preview);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Word 預覽產生失敗：${err.message}` : 'Word 預覽產生失敗，請稍後再試。'
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleExport = async (cachedPreview?: FrameWordPreviewResult) => {
    if (selectedMethods.length === 0 && !includeSummary) {
      setErrorMsg('請至少勾選一種解答方法，或勾選包含分析總表。');
      return;
    }
    setExporting(true);
    setErrorMsg(null);
    try {
      const fileName = await exportFrameWordReport({
        ...buildExportPayload(),
        diagramImages: cachedPreview?.diagramImages,
        stepImages: cachedPreview?.stepImages,
      });
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'frame',
        detail: `匯出結構學 Word 詳解：${docTitle.trim() || defaultTitle}`,
      });
      onExportSuccess(fileName);
      setPreviewData(null);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Word 檔案產生失敗：${err.message}` : 'Word 檔案產生失敗，請稍後再試。'
      );
    } finally {
      setExporting(false);
    }
  };

  if (previewData) {
    return (
      <FrameWordPreviewModal
        preview={previewData}
        exporting={exporting}
        onBack={() => setPreviewData(null)}
        onClose={() => {
          setPreviewData(null);
          onClose();
        }}
        onDownload={() => void handleExport(previewData)}
      />
    );
  }

  const renderMethodGroup = (groupTitle: string, ids: FrameSolutionMethod[]) => {
    const items = FRAME_EXPORT_METHODS.filter((m) => ids.includes(m.id));
    return (
      <div className="space-y-2">
        <div className="text-[11px] font-bold tracking-wide text-slate-600 dark:text-slate-400">
          {groupTitle}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {items.map((item) => {
            const checked = selectedMethods.includes(item.id);
            const avail = getMethodAvailability(item.id);
            const isCurrent = item.id === activeMethod;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleMethod(item.id)}
                className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                  checked
                    ? 'border-blue-500 bg-blue-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-500'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                  }`}
                >
                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {item.label}
                    </span>
                    {isCurrent && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-sky-900/70 dark:text-sky-300">
                        目前檢視
                      </span>
                    )}
                    {!avail.applicable && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        {avail.note ?? '不適用'}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                    {item.shortDesc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={() => !exporting && !loadingPreview && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="frame-export-word-title"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <h3
              id="frame-export-word-title"
              className="text-sm font-bold text-slate-950 dark:text-white"
            >
              匯出結構學詳解 Word 檔（.docx）
            </h3>
          </div>
          <button
            type="button"
            disabled={exporting || loadingPreview}
            onClick={onClose}
            aria-label="關閉匯出視窗"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Document title */}
          <div>
            <label
              htmlFor="frame-word-title-input"
              className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              報告書標題與檔案名稱
            </label>
            <input
              id="frame-word-title-input"
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              placeholder="輸入題目名稱作為 Word 檔名"
            />
          </div>

          {/* Quick select strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              已選擇{' '}
              <span className="font-mono text-blue-700 dark:text-sky-400">
                {selectedMethods.length}
              </span>{' '}
              / {FRAME_EXPORT_METHODS.length} 種解法
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedMethods([activeMethod])}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                僅目前（{activeMethodLabel}）
              </button>
              <button
                type="button"
                onClick={() => setSelectedMethods([...DISPLACEMENT_METHOD_IDS])}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                全部位移法
              </button>
              <button
                type="button"
                onClick={() => setSelectedMethods([...FORCE_METHOD_IDS])}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                全部力法／能量法
              </button>
              <button
                type="button"
                onClick={() => setSelectedMethods([...TRUSS_METHOD_IDS])}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                全部桁架專法
              </button>
              <button
                type="button"
                onClick={() => setSelectedMethods(FRAME_EXPORT_METHODS.map((m) => m.id))}
                className="rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
              >
                全選 {FRAME_EXPORT_METHODS.length} 法
              </button>
              <button
                type="button"
                onClick={() => setSelectedMethods([])}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
              >
                清空
              </button>
            </div>
          </div>

          {/* Method checkboxes */}
          {renderMethodGroup('位移法（4 種）', DISPLACEMENT_METHOD_IDS)}
          {renderMethodGroup('力法／能量法（5 種）', FORCE_METHOD_IDS)}
          {renderMethodGroup('桁架專法（3 種）', TRUSS_METHOD_IDS)}

          {/* Extra report sections */}
          <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="text-[11px] font-bold tracking-wide text-slate-600 dark:text-slate-400">
              附加報告內容
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeSummary}
                onChange={(e) => setIncludeSummary(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>包含靜力平衡檢核、支承反力、節點變位與各桿端內力極值總表</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeDiagrams}
                onChange={(e) => setIncludeDiagrams(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>包含白底高解析結構簡圖、彎矩圖（BMD）與剪力圖（SFD）附圖</span>
            </label>
            {result.symmetry?.isSymmetric && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={includeSymmetry}
                  onChange={(e) => setIncludeSymmetry(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>包含對稱／反對稱半結構濃縮分析與疊加還原表</span>
              </label>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            可先預覽完整 Word 內容與附圖，或直接下載 .docx 檔案
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting || loadingPreview}
              onClick={onClose}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              取消
            </button>
            <button
              type="button"
              disabled={exporting || loadingPreview}
              onClick={() => void handleOpenPreview()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-60 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60"
            >
              {loadingPreview ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>產生預覽中…</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>預覽完整解答</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={exporting || loadingPreview}
              onClick={() => void handleExport()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>產生 Word 檔中…</span>
                </>
              ) : (
                <>
                  <FileDown className="h-3.5 w-3.5" />
                  <span>匯出 Word 解答 (.docx)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
