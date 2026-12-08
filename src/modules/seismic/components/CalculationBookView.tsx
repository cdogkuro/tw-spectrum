import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileDown,
  FileSpreadsheet,
  FileText,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { APP_VERSION } from '../../../config/version';
import { logUsageEvent } from '../../../utils/usageLogger';
import { PERIOD_METHOD_LABELS } from '../engine/spectrumEngine';
import { exportSpectrumCsv, renderSvgToPngBuffer } from '../storage/spectrumStorage';
import type { SpectrumDisplayMode, SpectrumResult } from '../types/spectrum';
import {
  buildPlainTextCalculationBook,
  deriveFuFormula,
  deriveSaFormula,
  describeRatioModification,
  exportDocxCalculationBook,
} from '../utils/calculationBook';
import { exportPdfCalculationBook, type PdfChartImage } from '../utils/pdfCalculationBook';
import { SpectrumChart } from './SpectrumChart';
import { StoryForceDistributionCard } from './StoryForceDistributionCard';

interface CalculationBookViewProps {
  projectName: string;
  result: SpectrumResult;
  displayMode: SpectrumDisplayMode;
  showBaseSpectrum: boolean;
  showIndividualFaults: boolean;
  showEnvelope: boolean;
  isDark: boolean;
  appVersion?: string;
}

export const CalculationBookView: React.FC<CalculationBookViewProps> = ({
  projectName,
  result,
  displayMode,
  showBaseSpectrum,
  showIndividualFaults,
  showEnvelope,
  isDark,
  appVersion = APP_VERSION,
}) => {
  const chartSvgRef = useRef<SVGSVGElement | null>(null);
  const storyChartSvgRef = useRef<SVGSVGElement | null>(null);
  const [fontScale, setFontScale] = useState(100);
  const [copied, setCopied] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const sadDer = deriveSaFormula('DBE', result);
  const samDer = deriveSaFormula('MCE', result);
  const fuDbeDer = deriveFuFormula('DBE', result);
  const fuMceDer = deriveFuFormula('MCE', result);

  const reportTitle = projectName || `${result.locationLabel} 耐震設計計算書`;
  const todayStr = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const handleExportWord = async () => {
    setExportingWord(true);
    try {
      let pngBytes: Uint8Array | null = null;
      if (chartSvgRef.current) {
        const rendered = await renderSvgToPngBuffer(chartSvgRef.current, '#FFFFFF');
        pngBytes = rendered?.bytes ?? null;
      }
      let storyPngBytes: Uint8Array | null = null;
      if (storyChartSvgRef.current) {
        const renderedStory = await renderSvgToPngBuffer(storyChartSvgRef.current, '#FFFFFF');
        storyPngBytes = renderedStory?.bytes ?? null;
      }
      await exportDocxCalculationBook(reportTitle, result, pngBytes, storyPngBytes, appVersion);
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'seismic',
        detail: `匯出耐震 Word 計算書：${reportTitle}`,
      });
      setStatusMsg('已成功輸出 Word 計算書 (.docx)');
      setTimeout(() => setStatusMsg(null), 3000);
    } catch {
      setStatusMsg('Word 計算書匯出失敗，請重試');
      setTimeout(() => setStatusMsg(null), 3000);
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      let spectrumChart: PdfChartImage | null = null;
      if (chartSvgRef.current) {
        const rendered = await renderSvgToPngBuffer(chartSvgRef.current, '#FFFFFF');
        if (rendered) {
          spectrumChart = {
            dataUrl: rendered.dataUrl,
            width: rendered.width,
            height: rendered.height,
          };
        }
      }
      let storyChart: PdfChartImage | null = null;
      if (storyChartSvgRef.current) {
        const renderedStory = await renderSvgToPngBuffer(storyChartSvgRef.current, '#FFFFFF');
        if (renderedStory) {
          storyChart = {
            dataUrl: renderedStory.dataUrl,
            width: renderedStory.width,
            height: renderedStory.height,
          };
        }
      }
      await exportPdfCalculationBook(reportTitle, result, spectrumChart, storyChart, appVersion);
      void logUsageEvent({
        action: 'export_pdf',
        moduleId: 'seismic',
        detail: `匯出耐震 PDF 計算書：${reportTitle}`,
      });
      setStatusMsg('已成功輸出 A4 排版 PDF 計算書 (.pdf)');
      setTimeout(() => setStatusMsg(null), 3200);
    } catch {
      setStatusMsg('PDF 計算書匯出失敗，請重試');
      setTimeout(() => setStatusMsg(null), 3200);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleCopyPlainText = async () => {
    const text = buildPlainTextCalculationBook(reportTitle, result, appVersion);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setStatusMsg('裝置不支援剪貼簿自動複製');
      setTimeout(() => setStatusMsg(null), 2600);
    }
  };

  const vStarDivisor = result.isTaipei ? '3.5' : '4.2';

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Export & Font Controls Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingWord}
            onClick={handleExportWord}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            {exportingWord ? '正在產生 Word...' : '匯出 Word 計算書 (.docx)'}
          </button>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={handleExportPdf}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-500 whitespace-nowrap"
          >
            <FileDown className="h-4 w-4" />
            {exportingPdf ? '正在排版 PDF...' : '輸出 PDF 計算書 (.pdf)'}
          </button>

          <button
            type="button"
            onClick={handleCopyPlainText}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? '已複製全文' : '複製純文字'}
          </button>

          <button
            type="button"
            onClick={() => {
              exportSpectrumCsv(reportTitle, result);
              void logUsageEvent({
                action: 'export_csv',
                moduleId: 'seismic',
                detail: `匯出耐震反應譜 CSV：${reportTitle}`,
              });
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4" />
            匯出 CSV 譜值
          </button>
        </div>

        {/* Font Size Scaling (matching Python v1.4 feature) */}
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-500 dark:text-slate-400">字體</span>
          <button
            type="button"
            onClick={() => setFontScale((s) => Math.max(80, s - 10))}
            aria-label="縮小字體"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {fontScale}%
          </span>
          <button
            type="button"
            onClick={() => setFontScale((s) => Math.min(150, s + 10))}
            aria-label="放大字體"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFontScale(100)}
            aria-label="重設字體大小"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="no-print rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200">
          {statusMsg}
        </div>
      )}

      {/* Printable 8-Chapter Engineering Calculation Book */}
      <article
        style={{ fontSize: `${fontScale}%` }}
        className="space-y-8 rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900 print:border-0 print:p-0"
      >
        {/* Document Header */}
        <header className="border-b-2 border-slate-900 pb-4 dark:border-slate-700">
          <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl dark:text-white">
            建築物耐震設計反應譜及設計地震力計算報告書
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            <span>專案名稱：{reportTitle}</span>
            <span aria-hidden="true">·</span>
            <span>計算日期：{todayStr}</span>
            <span aria-hidden="true">·</span>
            <span>規範依據：台灣建築物耐震設計規範及解說</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">系統版本：{appVersion}</span>
          </div>
        </header>

        {/* Chapter 1 */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">一、工址資訊</h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <tbody className="divide-y divide-slate-200 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                <tr>
                  <th className="w-48 bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    工址位置
                  </th>
                  <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                    {result.locationLabel}
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    地盤分類
                  </th>
                  <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">{result.soilLabel}</td>
                </tr>
                {!result.isTaipei && (
                  <>
                    <tr>
                      <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                        設計地震震區係數 (DBE)
                      </th>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        SsD = {result.ssD.toFixed(3)}，S1D = {result.s1D.toFixed(3)}
                        {result.nearFaultActive &&
                          `（基準 SsD=${result.baseSsD.toFixed(3)}, S1D=${result.baseS1D.toFixed(3)}）`}
                      </td>
                    </tr>
                    <tr>
                      <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                        最大考量震區係數 (MCE)
                      </th>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        SsM = {result.ssM.toFixed(3)}，S1M = {result.s1M.toFixed(3)}
                        {result.nearFaultActive &&
                          `（基準 SsM=${result.baseSsM.toFixed(3)}, S1M=${result.baseS1M.toFixed(3)}）`}
                      </td>
                    </tr>
                  </>
                )}
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    有效阻尼比與修正係數
                  </th>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    ξ = {result.dampingRatio.toFixed(1)}% · Bs = {result.bs.toFixed(2)} · B1 ={' '}
                    {result.b1.toFixed(2)}（表 3-1）
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {result.nearFaultActive && result.faultDetails.length > 0 && (
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-semibold text-rose-700 dark:text-rose-400">
                近斷層效應明細（規範表 2-3-1 至 2-3-4，多斷層包絡分析）
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-slate-200 text-left font-mono text-xs tabular-nums dark:border-slate-800">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="px-3 py-2 font-sans font-medium">斷層名稱</th>
                      <th className="px-3 py-2 font-medium">距離 (km)</th>
                      <th className="px-3 py-2 font-medium">SsD</th>
                      <th className="px-3 py-2 font-medium">S1D</th>
                      <th className="px-3 py-2 font-medium">SsM</th>
                      <th className="px-3 py-2 font-medium">S1M</th>
                      <th className="px-3 py-2 font-medium">SDS</th>
                      <th className="px-3 py-2 font-medium">T0D (s)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {result.faultDetails.map((fd) => (
                      <tr key={fd.name}>
                        <td className="px-3 py-2 font-sans">{fd.name}</td>
                        <td className="px-3 py-2">
                          {Number.isInteger(fd.distanceKm)
                            ? fd.distanceKm.toFixed(1)
                            : Number(fd.distanceKm.toFixed(4))}
                        </td>
                        <td className="px-3 py-2">{fd.SSD.toFixed(3)}</td>
                        <td className="px-3 py-2">{fd.S1D.toFixed(3)}</td>
                        <td className="px-3 py-2">{fd.SSM.toFixed(3)}</td>
                        <td className="px-3 py-2">{fd.S1M.toFixed(3)}</td>
                        <td className="px-3 py-2 font-semibold text-blue-700 dark:text-sky-400">
                          {fd.Sds.toFixed(3)}
                        </td>
                        <td className="px-3 py-2">{fd.T0Damped.toFixed(3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* Chapters 2, 3, 4 */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            二、工址放大係數及三、四、DBE／MCE 反應譜參數
          </h2>
          {result.isTaipei ? (
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {result.taipeiZoneLabel} 依規範表 2-6(c) 直接給定 SDS = 0.600、SMS = 0.800 及轉換週期 T0 ={' '}
              {result.T0.toFixed(2)} sec，不需另計工址放大係數 Fa、Fv。
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3.5 font-mono text-xs tabular-nums dark:border-slate-800">
                <div className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                  2.1 設計地震 (DBE) 工址放大係數（表 2-4）
                </div>
                <div className="mt-1.5 text-slate-600 dark:text-slate-300">
                  Fa = {result.faD?.toFixed(2)}（SsD = {result.ssD.toFixed(3)}） · Fv ={' '}
                  {result.fvD?.toFixed(2)}（S1D = {result.s1D.toFixed(3)}）
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5 font-mono text-xs tabular-nums dark:border-slate-800">
                <div className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                  2.2 最大考量地震 (MCE) 工址放大係數（表 2-4）
                </div>
                <div className="mt-1.5 text-slate-600 dark:text-slate-300">
                  Fa = {result.faM?.toFixed(2)}（SsM = {result.ssM.toFixed(3)}） · Fv ={' '}
                  {result.fvM?.toFixed(2)}（S1M = {result.s1M.toFixed(3)}）
                </div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-left text-xs sm:text-sm dark:border-slate-800">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-4 py-2.5 font-medium">反應譜參數</th>
                  <th className="px-4 py-2.5 font-medium">設計地震 (DBE)</th>
                  <th className="px-4 py-2.5 font-medium">最大考量地震 (MCE)</th>
                  <th className="px-4 py-2.5 font-medium">
                    中小度地震 (SaD*, /{result.moderateDivisor})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-slate-800">
                <tr>
                  <td className="px-4 py-2 font-sans text-slate-700 dark:text-slate-300">短週期譜加速度係數</td>
                  <td className="px-4 py-2 text-blue-700 dark:text-sky-400">
                    SDS = {result.Sds.toFixed(3)} g（修正 {result.SdsDamped.toFixed(3)} g）
                  </td>
                  <td className="px-4 py-2 text-amber-700 dark:text-amber-400">
                    SMS = {result.Sms.toFixed(3)} g（修正 {result.SmsDamped.toFixed(3)} g）
                  </td>
                  <td className="px-4 py-2 text-emerald-700 dark:text-emerald-400">
                    SDS* = {result.SdsModerate.toFixed(4)} g（修正 {result.SdsModerateDamped.toFixed(4)} g）
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-sans text-slate-700 dark:text-slate-300">一秒週期譜加速度係數</td>
                  <td className="px-4 py-2">SD1 = {result.Sd1.toFixed(3)} g</td>
                  <td className="px-4 py-2">SM1 = {result.Sm1.toFixed(3)} g</td>
                  <td className="px-4 py-2">SD1* = {result.Sd1Moderate.toFixed(4)} g</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-sans text-slate-700 dark:text-slate-300">原始轉換週期 T0</td>
                  <td className="px-4 py-2">{result.T0.toFixed(3)} sec</td>
                  <td className="px-4 py-2">{result.T0Mce.toFixed(3)} sec</td>
                  <td className="px-4 py-2">{result.T0Moderate.toFixed(3)} sec</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-sans text-slate-700 dark:text-slate-300">阻尼修正轉換週期 T0_damped</td>
                  <td className="px-4 py-2 font-semibold">{result.T0Damped.toFixed(3)} sec</td>
                  <td className="px-4 py-2 font-semibold">{result.T0MceDamped.toFixed(3)} sec</td>
                  <td className="px-4 py-2 font-semibold">{result.T0ModerateDamped.toFixed(3)} sec</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-sans text-slate-700 dark:text-slate-300">關鍵轉折週期 0.2T0 / 2.5T0</td>
                  <td className="px-4 py-2">
                    {result.tsD.toFixed(3)}s / {result.tlD.toFixed(3)}s
                  </td>
                  <td className="px-4 py-2">
                    {result.tsM.toFixed(3)}s / {result.tlM.toFixed(3)}s
                  </td>
                  <td className="px-4 py-2">
                    {result.tsModerate.toFixed(3)}s / {result.tlModerate.toFixed(3)}s
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Chapter 5 */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            五、建築物用途與結構參數
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-left text-xs sm:text-sm dark:border-slate-800">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                <tr>
                  <th className="w-48 bg-slate-50 px-4 py-2 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    建築物高度 hn / 總重量 W
                  </th>
                  <td className="px-4 py-2 font-mono tabular-nums">
                    hn = {result.buildingHeight.toFixed(2)} m · W = {result.weight.toFixed(1)} tf
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    基本週期與分析週期
                  </th>
                  <td className="px-4 py-2">
                    <span className="font-mono font-semibold tabular-nums">
                      T = {result.usedPeriod.toFixed(3)} sec
                    </span>{' '}
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      （{PERIOD_METHOD_LABELS[result.periodMethod]}，經驗值 {result.empiricalPeriod.toFixed(3)}s，上限 1.4T = {result.maxAllowedPeriod.toFixed(3)}s）
                    </span>
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    用途類別 / 用途係數 I / αy
                  </th>
                  <td className="px-4 py-2 font-mono tabular-nums">
                    <span className="font-sans">{result.buildingClass}</span> · I ={' '}
                    {result.importanceFactor.toFixed(2)} · αy = {result.alphaY.toFixed(2)}
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    結構系統（規範表 1-3）
                  </th>
                  <td className="px-4 py-2">{result.structuralSystemLabel}</td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    韌性容量 R / Ra / 高度限制
                  </th>
                  <td className="px-4 py-2 font-mono tabular-nums">
                    R = {result.R.toFixed(2)} · Ra = {result.Ra.toFixed(3)} · 限高：
                    <span className="font-sans">
                      {result.heightLimit === null ? '無限制' : `${result.heightLimit} m`}
                      {result.heightExceedsLimit ? '（超出限高！）' : ''}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Chapter 6 */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            六、設計地震力詳細計算（規範 2.2 節與 2.10 節）
          </h2>

          <div className="space-y-3 text-xs leading-relaxed sm:text-sm">
            {/* 6.1 */}
            <div className="print-break-inside-avoid rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                6.1 結構週期譜加速度 SaD(T) 與 SaM(T)
              </h3>
              <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1 font-mono text-xs tabular-nums">
                  <div className="font-sans font-medium text-blue-700 dark:text-sky-400">
                    設計地震 SaD：{sadDer.zoneLabel}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">{sadDer.formulaExpr}</div>
                  {sadDer.steps.map((s) => (
                    <div key={s} className="text-slate-600 dark:text-slate-300">
                      {s}
                    </div>
                  ))}
                  <div className="font-semibold text-blue-800 dark:text-sky-300">{sadDer.resultLine}</div>
                </div>
                <div className="space-y-1 font-mono text-xs tabular-nums">
                  <div className="font-sans font-medium text-amber-700 dark:text-amber-400">
                    最大考量地震 SaM：{samDer.zoneLabel}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">{samDer.formulaExpr}</div>
                  {samDer.steps.map((s) => (
                    <div key={s} className="text-slate-600 dark:text-slate-300">
                      {s}
                    </div>
                  ))}
                  <div className="font-semibold text-amber-800 dark:text-amber-300">{samDer.resultLine}</div>
                </div>
              </div>
              <div className="mt-3 border-t border-slate-200 pt-2.5 font-mono text-xs tabular-nums dark:border-slate-800">
                <span className="font-sans font-medium text-emerald-700 dark:text-emerald-400">
                  中小度地震設計譜加速度 SaD*(T)（規範 2.10.1 節
                  {result.nearFaultActive ? '，不計近斷層放大' : ''}）：
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  SaD*(T) = SaD{result.nearFaultActive ? ',base' : ''}(T) / {result.moderateDivisor} ={' '}
                  {result.baseSaDStruct.toFixed(4)} / {result.moderateDivisor} ={' '}
                </span>
                <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                  {result.saDModerateStruct.toFixed(4)} g
                </span>
              </div>
            </div>

            {/* 6.2 & 6.3 */}
            <div className="print-break-inside-avoid rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                6.2 地震力折減係數 Fu(DBE)／FuM(MCE) 與 6.3 修正比值 (SaD/Fu)m／(SaM/FuM)m
              </h3>
              <div className="mt-2.5 grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Left: DBE Fu(Ra) & (SaD/Fu)m */}
                <div className="space-y-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  <div className="font-sans font-medium text-blue-700 dark:text-sky-400">
                    設計地震 Fu(Ra)（公式 2-12）：{fuDbeDer.zoneLabel}
                  </div>
                  <div>{fuDbeDer.formulaExpr}</div>
                  {fuDbeDer.steps.map((s) => (
                    <div key={`dbe-${s}`}>{s}</div>
                  ))}
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {fuDbeDer.resultLine}（採用 Ra = {result.Ra.toFixed(3)}）
                  </div>
                  <div className="pt-1.5">
                    SaD / Fu = {result.saDStruct.toFixed(4)} / {result.fuDbe.toFixed(3)} ={' '}
                    {result.sadFuRatio.toFixed(4)}
                  </div>
                  <div className="font-semibold text-blue-800 dark:text-sky-300">
                    {describeRatioModification(result.sadFuRatio, result.sadFuM, 'SaD/Fu')}
                  </div>
                </div>

                {/* Right: MCE FuM(R) & (SaM/FuM)m */}
                <div className="space-y-1 border-t border-slate-200 pt-3 font-mono text-xs tabular-nums text-slate-700 md:border-t-0 md:border-l md:pt-0 md:pl-4 dark:border-slate-800 dark:text-slate-300">
                  <div className="font-sans font-medium text-amber-700 dark:text-amber-400">
                    最大考量地震 FuM(R)（公式 2-12，以 R 取代 Ra）：{fuMceDer.zoneLabel}
                  </div>
                  <div>{fuMceDer.formulaExpr}</div>
                  {fuMceDer.steps.map((s) => (
                    <div key={`mce-${s}`}>{s}</div>
                  ))}
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {fuMceDer.resultLine}（採用 R = {result.R.toFixed(2)}）
                  </div>
                  <div className="pt-1.5">
                    SaM / FuM = {result.saMStruct.toFixed(4)} / {result.fuMce.toFixed(3)} ={' '}
                    {result.samFumRatio.toFixed(4)}
                  </div>
                  <div className="font-semibold text-amber-800 dark:text-amber-300">
                    {describeRatioModification(result.samFumRatio, result.samFumM, 'SaM/FuM')}
                  </div>
                </div>
              </div>
            </div>

            {/* 6.4, 6.5, 6.6 */}
            <div className="print-break-inside-avoid grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  6.4 設計地震力 V（公式 2-1）
                </div>
                <div className="mt-2 space-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  <div>V = [I / (1.4αy)] × (SaD/Fu)m × W</div>
                  <div>
                    = [{result.importanceFactor.toFixed(2)} / (1.4×{result.alphaY.toFixed(2)})] ×{' '}
                    {result.sadFuM.toFixed(4)} × {result.weight.toFixed(1)}
                  </div>
                  <div className="pt-1 text-base font-bold text-slate-950 dark:text-white">
                    = {result.V.toFixed(3)} tf
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  6.5 中小度地震力 V*（{result.isTaipei ? '公式 2-13b' : '公式 2-13a'}）
                </div>
                <div className="mt-2 space-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  <div>V* = [(I·Fu) / ({vStarDivisor}αy)] × (SaD/Fu)m × W</div>
                  {result.nearFaultActive && (
                    <div className="font-sans text-[11px] text-amber-700 dark:text-amber-400">
                      ※ 採基準 SaD = {result.baseSaDStruct.toFixed(4)} g（不含近斷層）
                    </div>
                  )}
                  <div className="pt-1 text-base font-bold text-slate-950 dark:text-white">
                    = {result.VStar.toFixed(3)} tf
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  6.6 最大考量地震力 Vm（公式 2-13c）
                </div>
                <div className="mt-2 space-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  <div>Vm = [I / (1.4αy)] × (SaM/FuM)m × W</div>
                  <div>
                    = [{result.importanceFactor.toFixed(2)} / (1.4×{result.alphaY.toFixed(2)})] ×{' '}
                    {result.samFumM.toFixed(4)} × {result.weight.toFixed(1)}
                  </div>
                  <div className="pt-1 text-base font-bold text-slate-950 dark:text-white">
                    = {result.Vm.toFixed(3)} tf
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Chapter 7 */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            七、最小水平設計地震力判定（規範 2.10 節）
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-left text-xs sm:text-sm dark:border-slate-800">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-4 py-2.5 font-medium">檢核項目</th>
                  <th className="px-4 py-2.5 font-medium">水平總橫力 (tf)</th>
                  <th className="px-4 py-2.5 font-medium">地震力係數 (V / W)</th>
                  <th className="px-4 py-2.5 font-medium">控制判定</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-slate-800">
                <tr className={result.controllingKey === 'V' ? 'bg-blue-50/70 dark:bg-sky-950/40' : ''}>
                  <td className="px-4 py-2.5 font-sans">避免設計地震無法修復 V</td>
                  <td className="px-4 py-2.5 font-semibold">{result.V.toFixed(3)}</td>
                  <td className="px-4 py-2.5">{(result.V / result.weight).toFixed(4)}</td>
                  <td className="px-4 py-2.5 font-sans font-semibold text-blue-700 dark:text-sky-400">
                    {result.controllingKey === 'V' ? '★ 控制設計' : '—'}
                  </td>
                </tr>
                <tr className={result.controllingKey === 'V_star' ? 'bg-blue-50/70 dark:bg-sky-950/40' : ''}>
                  <td className="px-4 py-2.5 font-sans">避免中小度地震降伏 V*</td>
                  <td className="px-4 py-2.5 font-semibold">{result.VStar.toFixed(3)}</td>
                  <td className="px-4 py-2.5">{(result.VStar / result.weight).toFixed(4)}</td>
                  <td className="px-4 py-2.5 font-sans font-semibold text-blue-700 dark:text-sky-400">
                    {result.controllingKey === 'V_star' ? '★ 控制設計' : '—'}
                  </td>
                </tr>
                <tr className={result.controllingKey === 'Vm' ? 'bg-blue-50/70 dark:bg-sky-950/40' : ''}>
                  <td className="px-4 py-2.5 font-sans">避免最大考量地震崩塌 Vm</td>
                  <td className="px-4 py-2.5 font-semibold">{result.Vm.toFixed(3)}</td>
                  <td className="px-4 py-2.5">{(result.Vm / result.weight).toFixed(4)}</td>
                  <td className="px-4 py-2.5 font-sans font-semibold text-blue-700 dark:text-sky-400">
                    {result.controllingKey === 'Vm' ? '★ 控制設計' : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-4 dark:border-sky-800 dark:bg-sky-950/40">
            <div className="text-xs font-medium text-blue-800 dark:text-sky-300">
              最小水平設計地震力判定結果 · 控制公式：{result.controllingFormula}
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono tabular-nums">
              <span className="text-2xl font-bold text-slate-950 dark:text-white">
                Vd = {result.Vd.toFixed(3)} tf
              </span>
              <span className="text-sm text-slate-600 dark:text-slate-300">
                （{((result.Vd / result.weight) * 100).toFixed(2)}% W）
              </span>
            </div>
          </div>
        </section>

        {/* Chapter 8: Basement Horizontal Seismic Force */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            八、建築物地下部分之設計水平地震力（規範 2.12 節）
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            依規範公式 (2-16)，地下各層施加之設計水平地震力為該層靜載重乘以深度對應之水平震度{' '}
            <span className="font-mono font-semibold">K ≥ 0.1 × (1 − H/40) × SDS × I</span>
            （計算深度 H 超過 20m 時以 20m 計）。
          </p>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                8.1 設計地震水平震度 K（公式 2-16）
              </div>
              <div className="mt-2 space-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                <div>
                  H = {result.basementForce.depthM.toFixed(1)} m（採計{' '}
                  {result.basementForce.effectiveDepthM.toFixed(1)} m）
                </div>
                <div>
                  K = 0.1 × {result.basementForce.depthFactor.toFixed(4)} × {result.Sds.toFixed(3)} ×{' '}
                  {result.importanceFactor.toFixed(2)}
                </div>
                <div className="pt-1 text-base font-bold text-blue-700 dark:text-sky-400">
                  K = {result.basementForce.kDesign.toFixed(4)}
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-200">
                  Fb = K × Wb = {result.basementForce.forceDesign.toFixed(3)} tf
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                8.2 中小度地震水平震度 K*（規範 2.10.1 節）
              </div>
              <div className="mt-2 space-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                <div>
                  K* = K_base / {result.basementForce.moderateDivisor}（
                  {result.isTaipei ? '臺北盆地' : '一般/近斷層基準'}）
                </div>
                <div>SDS_base = {result.basementForce.baseSdsUsed.toFixed(3)} g</div>
                <div className="pt-1 text-base font-bold text-slate-950 dark:text-white">
                  K* = {result.basementForce.kModerate.toFixed(4)}
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-200">
                  Fb* = {result.basementForce.forceModerate.toFixed(3)} tf
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                8.3 最大考量地震水平震度 KM（規範 2.10.2 節）
              </div>
              <div className="mt-2 space-y-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                <div>
                  KM = 0.1 × {result.basementForce.depthFactor.toFixed(4)} × {result.Sms.toFixed(3)} ×{' '}
                  {result.importanceFactor.toFixed(2)}
                </div>
                <div>SMS = {result.Sms.toFixed(3)} g</div>
                <div className="pt-1 text-base font-bold text-amber-700 dark:text-amber-400">
                  KM = {result.basementForce.kMce.toFixed(4)}
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-200">
                  Fb,M = {result.basementForce.forceMce.toFixed(3)} tf
                </div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-left font-mono text-xs tabular-nums dark:border-slate-800">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-sans text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-3 py-2 font-medium">深度 H (m)</th>
                  <th className="px-3 py-2 font-medium">採計深度 (m)</th>
                  <th className="px-3 py-2 font-medium">(1 − H/40)</th>
                  <th className="px-3 py-2 font-medium">設計地震 K</th>
                  <th className="px-3 py-2 font-medium">中小度 K*</th>
                  <th className="px-3 py-2 font-medium">最大考量 KM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {result.basementForce.depthTable.map((row) => {
                  const isSelected = Math.abs(row.depthM - result.basementForce.depthM) < 0.01;
                  return (
                    <tr
                      key={row.depthM}
                      className={isSelected ? 'bg-blue-50/70 font-semibold dark:bg-sky-950/40' : ''}
                    >
                      <td className="px-3 py-2">
                        {row.depthM.toFixed(1)}
                        {isSelected ? ' ★' : ''}
                      </td>
                      <td className="px-3 py-2">{row.effectiveDepthM.toFixed(1)}</td>
                      <td className="px-3 py-2">{row.depthFactor.toFixed(4)}</td>
                      <td className="px-3 py-2 text-blue-700 dark:text-sky-400">
                        {row.kDesign.toFixed(4)}
                      </td>
                      <td className="px-3 py-2">{row.kModerate.toFixed(4)}</td>
                      <td className="px-3 py-2 text-amber-700 dark:text-amber-400">
                        {row.kMce.toFixed(4)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Chapter 9: Allowable Inter-Story Drift Seismic Force */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            九、容許層間相對側向位移角之地震力（規範 2.16 節）
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-left text-xs sm:text-sm dark:border-slate-800">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                <tr>
                  <th className="w-56 bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    位移角檢核用地震力 V_drift
                  </th>
                  <td className="px-4 py-2.5 font-mono tabular-nums">
                    <span className="text-base font-bold text-blue-700 dark:text-sky-400">
                      {result.driftForce.vDrift.toFixed(3)} tf
                    </span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      （C_drift = {result.driftForce.cDrift.toFixed(4)}，為 Vd 之{' '}
                      {(result.driftForce.scaleRatioToVd * 100).toFixed(1)}%）
                    </span>
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    檢核地震力計算式（2.16.1 節）
                  </th>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    V = [(I × Fu) / 4.2] × (SaD/Fu)m × W = [({result.importanceFactor.toFixed(2)} ×{' '}
                    {result.fuDbe.toFixed(3)}) / 4.2] × {result.sadFuM.toFixed(4)} ×{' '}
                    {result.weight.toFixed(1)} = {result.driftForce.vDrift.toFixed(3)} tf
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    容許層間相對側向位移角上限
                  </th>
                  <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">
                    <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                      Δ / h ≤ 0.005（0.5%）
                    </span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      （須計及結構平移與扭轉位移；避免中小度地震下非結構構材破壞）
                    </span>
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    建築物之間隔檢核係數（2.16.2 節）
                  </th>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    最小間隔位移放大係數 0.6 × 1.4 × αy × Ra = 0.6 × 1.4 × {result.alphaY.toFixed(2)} ×{' '}
                    {result.Ra.toFixed(3)} ={' '}
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {result.driftForce.separationMultiplier.toFixed(3)}
                    </span>
                    <span className="ml-2 text-slate-500 dark:text-slate-400">
                      （設計地震位移放大倍數 1.4αyRa = {result.driftForce.inelasticAmplification.toFixed(3)}；依公式(2-3)設計地震力計算位移，必要時計入 P-Δ 效應）
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Chapter 10: Column Vertical Seismic Force */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            十、柱垂直地震力（規範 2.18 節）
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            依規範 2.18 節解說，柱因與地表一起上下運動，其垂直地震力為柱單位長度重量乘以單位長度係數（一般區域與臺北盆地工址為{' '}
            <span className="font-mono">0.40 SDS I / 2αy</span>；近斷層工址為{' '}
            <span className="font-mono">0.80 SDS I / 3αy</span>）。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-left text-xs sm:text-sm dark:border-slate-800">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                <tr>
                  <th className="w-56 bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    工址區位判定
                  </th>
                  <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">
                    {result.verticalForce.regionNote}
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    計算公式（規範 2.18 節解說）
                  </th>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {result.verticalForce.formulaText}
                  </td>
                </tr>
                <tr>
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    數值代入
                  </th>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {result.verticalForce.substitutionText}
                  </td>
                </tr>
                <tr className="bg-blue-50/40 dark:bg-sky-950/20">
                  <th className="bg-slate-50 px-4 py-2.5 font-medium text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
                    柱垂直地震力單位長度係數
                  </th>
                  <td className="px-4 py-2.5 font-mono tabular-nums">
                    <span className="text-base font-bold text-blue-700 dark:text-sky-400">
                      {result.verticalForce.columnUnitLengthCoeff.toFixed(4)}
                    </span>
                    <span className="ml-2 font-sans text-xs text-slate-500 dark:text-slate-400">
                      （柱垂直地震力 = 柱單位長度重量 × {result.verticalForce.columnUnitLengthCoeff.toFixed(4)}）
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Chapter 11 */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            十一、設計反應譜圖（設計 DBE、最大考量 MCE 與中小度地震 SaD*）
          </h2>
          <SpectrumChart
            result={result}
            displayMode={displayMode}
            showBaseSpectrum={showBaseSpectrum}
            showIndividualFaults={showIndividualFaults}
            showEnvelope={showEnvelope}
            isDark={isDark}
            recordName={reportTitle}
            compactForPrint
            externalSvgRef={chartSvgRef}
          />
        </section>

        {/* Chapter 12: Vertical Distribution of Seismic Force, Base Shear & Overturning Moment */}
        <section className="print-break-inside-avoid space-y-3">
          <h2 className="text-base font-bold text-blue-800 dark:text-sky-400">
            十二、地震力豎向分配、層剪力與傾倒力矩（規範 2.11 節 & 2.15 節）
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            依規範公式 (2-17) 與 (2-18) 分配最小總橫力 Vd = {result.verticalDistribution.baseShear.toFixed(3)} tf 至地上{' '}
            {result.verticalDistribution.storyCount} 層：{result.verticalDistribution.ftFormulaNote}，頂層外加集中橫力 Ft ={' '}
            {result.verticalDistribution.ft.toFixed(3)} tf。傾倒力矩依公式 (2-21) 與表 2-8 折減因子 τ 計算，基底剪力 V_base ={' '}
            <strong className="font-mono text-rose-700 dark:text-rose-400">
              {result.verticalDistribution.baseShear.toFixed(3)} tf
            </strong>
            ，基底傾倒力矩 M0 ={' '}
            <strong className="font-mono text-emerald-700 dark:text-emerald-400">
              {result.verticalDistribution.baseOverturningMoment.toFixed(2)} tf·m
            </strong>
            （τ = {result.verticalDistribution.baseTau.toFixed(2)}）。
          </p>

          <StoryForceDistributionCard
            result={result}
            isDark={isDark}
            recordName={reportTitle}
            compactForPrint
            externalSvgRef={storyChartSvgRef}
          />

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-200 text-right font-mono text-xs tabular-nums dark:border-slate-800">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-sans text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-2.5 py-2 text-left font-medium">樓層</th>
                  <th className="px-2.5 py-2 font-medium">hx (m)</th>
                  <th className="px-2.5 py-2 font-medium">Wx (tf)</th>
                  <th className="px-2.5 py-2 font-medium">Wx·hx</th>
                  <th className="px-2.5 py-2 font-medium">Fx (tf)</th>
                  <th className="px-2.5 py-2 font-medium">Ft (tf)</th>
                  <th className="px-2.5 py-2 font-medium">合計橫力</th>
                  <th className="px-2.5 py-2 font-medium">層剪力 Vx</th>
                  <th className="px-2.5 py-2 font-medium">τ</th>
                  <th className="px-2.5 py-2 font-medium">傾倒力矩 Mx</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {[...result.verticalDistribution.stories].reverse().map((s) => (
                  <tr key={`cb-story-${s.level}`}>
                    <td className="px-2.5 py-1.5 text-left font-sans font-semibold">
                      {s.floorLabel} ({s.storyLabel})
                    </td>
                    <td className="px-2.5 py-1.5">{s.elevation.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5">{s.weight.toFixed(1)}</td>
                    <td className="px-2.5 py-1.5">{s.wh.toFixed(1)}</td>
                    <td className="px-2.5 py-1.5 text-blue-700 dark:text-sky-400">
                      {s.fx.toFixed(3)}
                    </td>
                    <td className="px-2.5 py-1.5 text-amber-700 dark:text-amber-400">
                      {s.ft > 0 ? s.ft.toFixed(3) : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 font-semibold">{s.totalForce.toFixed(3)}</td>
                    <td className="px-2.5 py-1.5 text-rose-700 dark:text-rose-400">
                      {s.storyShear.toFixed(3)}
                    </td>
                    <td className="px-2.5 py-1.5">{s.tau.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-emerald-700 dark:text-emerald-400">
                      {s.overturningMoment.toFixed(2)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold dark:bg-slate-950/70">
                  <td className="px-2.5 py-2 text-left font-sans">1F 基底 (GL)</td>
                  <td className="px-2.5 py-2">0.00</td>
                  <td className="px-2.5 py-2">{result.verticalDistribution.totalWeight.toFixed(1)}</td>
                  <td className="px-2.5 py-2">{result.verticalDistribution.sumWh.toFixed(1)}</td>
                  <td className="px-2.5 py-2">
                    {result.verticalDistribution.distributedForceTotal.toFixed(3)}
                  </td>
                  <td className="px-2.5 py-2">{result.verticalDistribution.ft.toFixed(3)}</td>
                  <td className="px-2.5 py-2">{result.verticalDistribution.baseShear.toFixed(3)}</td>
                  <td className="px-2.5 py-2 text-rose-700 dark:text-rose-400">
                    {result.verticalDistribution.baseShear.toFixed(3)}
                  </td>
                  <td className="px-2.5 py-2">{result.verticalDistribution.baseTau.toFixed(2)}</td>
                  <td className="px-2.5 py-2 text-emerald-700 dark:text-emerald-400">
                    {result.verticalDistribution.baseOverturningMoment.toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </article>
    </div>
  );
};
