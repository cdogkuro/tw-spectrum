import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  FileText,
  Info,
  Printer,
  Scale,
} from 'lucide-react';
import {
  ENCLOSURE_NAMES,
  TERRAIN_NAMES,
  TERRAIN_PARAMS,
  TOPO_FEATURE_NAMES,
} from '../data/windCodeData';
import {
  KzCoefficient,
  combineLoads,
  combineLoadsLinearized,
} from '../engine/windEngine';
import type { WindCalculationResult } from '../types/wind';
import { logUsageEvent } from '../../../utils/usageLogger';
import { exportWindPdfReport, exportWindWordReport } from '../utils/windReportExport';

export interface WindCalculationReportViewProps {
  result: WindCalculationResult;
  projectName?: string;
  onToast?: (msg: string) => void;
}

function fmtForce(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '未輸出';
  return `${(value / 1000).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} tf（${value.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} kgf）`;
}

function fmtMoment(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '未輸出';
  return `${(value / 1000).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} tf-m（${value.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} kgf-m）`;
}

export const WindCalculationReportView: React.FC<WindCalculationReportViewProps> = ({
  result,
  projectName,
  onToast,
}) => {
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // 2.12 節互動試算器（針對使用者輸入之同量綱構件效應）
  const [comboDirection, setComboDirection] = useState<'primary' | 'orthogonal'>('primary');
  const [effWdHat, setEffWdHat] = useState('100');
  const [effWdBar, setEffWdBar] = useState('47.2');
  const [effWlHat, setEffWlHat] = useState('45');
  const [effWtHat, setEffWtHat] = useState('15');

  const gPrimary = result.method === 'general' ? result.G : 1.88;
  const gOrthogonal = result.method === 'general' ? result.G_orth : 1.88;
  const gForLinear = comboDirection === 'primary' ? gPrimary : gOrthogonal;
  const primaryUsesGf =
    result.method === 'general' && !result.open_structure && result.is_flexible;
  const orthogonalUsesGf =
    result.method === 'general' && !result.open_structure && result.is_flexible_orth;
  const primarySym = primaryUsesGf ? 'Gf,X' : 'G_X';
  const orthogonalSym = orthogonalUsesGf ? 'Gf,Y' : 'G_Y';
  const activeSym =
    result.method === 'general'
      ? comboDirection === 'primary'
        ? primarySym
        : orthogonalSym
      : 'G';
  const gLabelPrimary =
    result.method === 'general'
      ? `${primarySym} = ${gPrimary.toFixed(3)}`
      : 'G = 1.880（2.7 節保守值）';
  const gLabelOrthogonal =
    result.method === 'general'
      ? `${orthogonalSym} = ${gOrthogonal.toFixed(3)}`
      : 'G = 1.880（2.7 節保守值）';

  const calcAlongwindLinearFactor = (g: number) => {
    const gustTerm = 1.128 * g;
    return 1.0 / gustTerm + (0.7 * (gustTerm - 1.0)) / gustTerm;
  };
  const alphaDx = calcAlongwindLinearFactor(gPrimary);
  const alphaDy = calcAlongwindLinearFactor(gOrthogonal);

  const comboAnalysis = (() => {
    const wdHat = Number(effWdHat);
    const wdBar = Number(effWdBar);
    const wlHat = Number(effWlHat);
    const wtHat = Number(effWtHat);
    if (![wdHat, wdBar, wlHat, wtHat].every(Number.isFinite) || gForLinear <= 0) {
      return null;
    }
    const exact = combineLoads(wdHat, wdBar, wlHat, wtHat);
    const linear = combineLoadsLinearized(wdHat, wlHat, wtHat, gForLinear);
    const dynAlong = Math.abs(wdHat - wdBar);
    const dynLat = Math.abs(wlHat + wtHat);
    const minDyn = Math.min(dynAlong, dynLat);
    const maxDyn = Math.max(dynAlong, dynLat);
    const dynRatio = maxDyn === 0 ? 1 : minDyn === 0 ? Infinity : maxDyn / minDyn;

    const warnings: string[] = [];
    if (Math.abs(wdBar) > Math.abs(wdHat) && wdHat !== 0) {
      warnings.push('平均順風效應 |W̄_D| 大於順風設計效應 |Ŵ_D|，請確認兩者是否來自同一載重與相同單位。');
    }
    if (wlHat * wtHat < 0) {
      warnings.push('橫風效應 Ŵ_L 與扭轉效應 Ŵ_T 異號將互相抵銷；求取構件最不利效應時，應考慮 ±Ŵ_L、±Ŵ_T 同號疊加。');
    }
    if (linear < exact * 0.98 || linear < Math.abs(wdHat) * 0.999 || dynRatio > 2.5) {
      warnings.push(
        `順風動態效應 |Ŵ_D − W̄_D| = ${dynAlong.toFixed(2)} 與橫風＋扭轉效應 |Ŵ_L + Ŵ_T| = ${dynLat.toFixed(2)} 大小相差較大（或線性化值低於精確 SRSS／單向 Ŵ_D）；依 2.12 節解說，線性化式可能偏不保守，應改採精確 SRSS、適當調整線性化係數或併同檢核單向載重。`
      );
    }
    return { exact, linear, dynAlong, dynLat, warnings };
  })();

  const handleExportWord = async () => {
    if (exportingWord) return;
    setExportingWord(true);
    try {
      await exportWindWordReport(result, projectName);
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'wind',
        detail: `匯出耐風 Word 報告（含高解析圖表）：${projectName || result.input.location}`,
      });
      onToast?.('已匯出風力計算報告 Word 檔 (.docx，含 300-DPI 圖表)');
    } catch {
      onToast?.('匯出 Word 報告失敗，請重試');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportWindPdfReport(result, projectName);
      void logUsageEvent({
        action: 'export_pdf',
        moduleId: 'wind',
        detail: `匯出耐風 PDF 計算書（含高解析圖表）：${projectName || result.input.location}`,
      });
      onToast?.('已匯出風力計算書 PDF 檔 (.pdf，含 300-DPI 圖表)');
    } catch {
      onToast?.('匯出 PDF 計算書失敗，請重試');
    } finally {
      setExportingPdf(false);
    }
  };

  const inp = result.input;
  const terrainP = TERRAIN_PARAMS[inp.terrain];

  return (
    <div className="space-y-4">
      {/* Header bar + Export actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-950 sm:text-base dark:text-white">
            {result.method === 'general'
              ? '一般法設計風力計算結果（第 2 章 2.1～2.12 節）'
              : '低矮建築物簡化法計算結果（第 2 章 2.13 節）'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            建築物耐風設計規範及解說 · {inp.location} · h×B×L = {inp.h}×{inp.B}×{inp.L} m · {inp.n_levels} 層
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportWord()}
            disabled={exportingWord || exportingPdf}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
          >
            <FileDown className="h-4 w-4" />
            <span>{exportingWord ? '匯出中…' : '匯出 Word (.docx)'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf || exportingWord}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-500 cursor-pointer"
          >
            <FileText className="h-4 w-4" />
            <span>{exportingPdf ? '產生 PDF…' : '匯出 PDF (.pdf)'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>列印</span>
          </button>
        </div>
      </div>

      {/* Applicability Banner */}
      {result.applicable ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div>
            <div className="font-bold">規範適用條件檢核通過</div>
            <p className="mt-0.5 opacity-90">
              {result.method === 'general'
                ? '可依本次計算結果進行設計；請將兩正交方向之 WD、WL、WT 分別建立載重案例並依 2.12 節組合。'
                : '符合 2.13 節低矮建築物簡化法適用條件；請依 2.12 節進行設計風力組合，並依第 4.2 節檢核層間變位角。'}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>含有規範適用性警告（未輸出或受限項目不得直接用於最終設計）</span>
          </div>
          <ul className="mt-2 space-y-1 pl-6 list-disc">
            {result.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Notes */}
      {result.method === 'general' && result.notes.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-950 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
          <div className="flex items-center gap-2 font-semibold">
            <Info className="h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
            <span>計算路徑說明</span>
          </div>
          <ul className="mt-1.5 space-y-1 pl-6 list-disc">
            {result.notes.map((n, idx) => (
              <li key={idx}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {result.method === 'general' ? '頂部風速壓 q(h) / 陣風因子' : '高度調整係數 λ / Kzt(h)'}
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-950 dark:text-white">
            {result.method === 'general'
              ? `${result.q_h.toFixed(2)} kgf/m²`
              : `λ = ${result.lambda.toFixed(4)}`}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {result.method === 'general'
              ? `${result.G_type} = ${result.G.toFixed(3)}`
              : `[I·V10]² = ${result.IV2.toFixed(1)} · Kzt(h) = ${result.Kzt_h.toFixed(3)}`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">X 向順風底部總剪力 V_D</div>
          <div className="mt-1 font-mono text-lg font-bold text-blue-700 dark:text-sky-400">
            {(result.base_shear_D / 1000).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            tf
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {result.base_shear_D.toLocaleString('en-US', { maximumFractionDigits: 1 })} kgf · M_D ={' '}
            {(result.overturning_moment_D / 1000).toFixed(1)} tf-m
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">X 向橫風底部剪力 V_L</div>
          <div className="mt-1 font-mono text-lg font-bold text-rose-600 dark:text-rose-400">
            {result.crosswind.base_shear_L !== null
              ? `${(result.crosswind.base_shear_L / 1000).toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })} tf`
              : '未輸出'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {result.crosswind.method}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">底部設計扭矩 T</div>
          <div className="mt-1 font-mono text-lg font-bold text-violet-700 dark:text-violet-400">
            {result.torsion.base_torsion !== null
              ? `${(result.torsion.base_torsion / 1000).toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })} tf-m`
              : '未輸出'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {result.torsion.method}
          </div>
        </div>
      </div>

      {/* Detailed Calculation Sections */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Section 1: Basic & Kzt */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
          <h4 className="mb-3 border-b border-slate-100 pb-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-white">
            一、基本參數與地形係數 Kzt
          </h4>
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">基本設計風速 V₁₀(C) / 用途係數 I</dt>
              <dd className="font-mono font-medium">
                {inp.v10c.toFixed(1)} m/s · I = {inp.I}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">地況參數</dt>
              <dd className="font-mono">
                {TERRAIN_NAMES[inp.terrain]}（α={terrainP.alpha}, zg={terrainP.zg}m）
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">封閉型式</dt>
              <dd className="font-medium">
                {ENCLOSURE_NAMES[inp.enclosure]}
                {result.method === 'general' && `（±GCpi = ±${result.GCpi.toFixed(3)}，Ri=${result.Ri.toFixed(3)}）`}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">地形係數 Kzt(h)</dt>
              <dd className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                {result.Kzt_h.toFixed(3)}
                {result.topo &&
                  `（${result.topo.feature ? TOPO_FEATURE_NAMES[result.topo.feature] : ''} K1=${result.topo.K1.toFixed(3)}, K2=${result.topo.K2.toFixed(3)}, K3=${result.topo.K3.toFixed(3)}）`}
              </dd>
            </div>
            {result.method === 'general' && (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">牆面計算路徑</dt>
                <dd className="font-medium">
                  {result.open_structure
                    ? '式 (2.4) 開放式建築物'
                    : result.calculation_method === 'simplified'
                      ? '2.2 節解說公式'
                      : '式 (2.1)/(2.2) 逐表面法'}
                </dd>
              </div>
            )}
          </dl>
        </section>

        {/* Section 2: Velocity pressure & Gust factor OR Low-Rise Coefficients */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
          {result.method === 'general' ? (
            <>
              <h4 className="mb-3 border-b border-slate-100 pb-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-white">
                二、風速壓 q(h) 與陣風反應因子（2.6～2.7 節）
              </h4>
              <dl className="space-y-1.5">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">高度係數 K(h) / 風速壓 q(h)</dt>
                  <dd className="font-mono font-medium">
                    K={KzCoefficient(inp.h, inp.terrain).toFixed(4)} · q(h)={result.q_h.toFixed(2)} kgf/m²
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">自然頻率判定（X向 / Y向）</dt>
                  <dd className="font-mono text-right">
                    {result.fn.toFixed(3)} Hz（{result.is_flexible ? '柔性' : '普通'}） /{' '}
                    {result.fn_orth.toFixed(3)} Hz（{result.is_flexible_orth ? '柔性' : '普通'}）
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">等效高度 z̄ / Iz̄ / L̄z</dt>
                  <dd className="font-mono">
                    {result.gust_rigid.zbar.toFixed(2)}m · {result.gust_rigid.Iz.toFixed(4)} ·{' '}
                    {result.gust_rigid.Lz.toFixed(1)}m
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">背景反應 Q（X向 / Y向）</dt>
                  <dd className="font-mono">
                    {result.gust_rigid.Q.toFixed(4)} / {result.gust_rigid_orth.Q.toFixed(4)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">普通建築物 G（式 2.9，X / Y）</dt>
                  <dd className="font-mono">
                    {result.gust_rigid.G.toFixed(3)} / {result.gust_rigid_orth.G.toFixed(3)}
                    <span className="ml-1 text-[10px] text-slate-400">（簡化保守 1.880）</span>
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">柔性建築物 Gf（式 2.13，X / Y）</dt>
                  <dd className="font-mono">
                    {result.gust_flexible.Gf.toFixed(3)} / {result.gust_flexible_orth.Gf.toFixed(3)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">共振反應 R / gR（式 2.14～2.19）</dt>
                  <dd className="font-mono text-right">
                    R={result.gust_flexible.R.toFixed(4)} / {result.gust_flexible_orth.R.toFixed(4)} ·
                    gR={result.gust_flexible.gR.toFixed(3)} / {result.gust_flexible_orth.gR.toFixed(3)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <dt>V̄z̄（式 2.19） / N₁（X / Y）</dt>
                  <dd className="font-mono">
                    {result.gust_flexible.Vz.toFixed(2)} m/s · N₁={result.gust_flexible.N1.toFixed(3)} /{' '}
                    {result.gust_flexible_orth.N1.toFixed(3)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-t border-slate-100 pt-1.5 dark:border-slate-800">
                  <dt className="font-medium text-slate-700 dark:text-slate-200">
                    設計採用陣風因子（X / Y）
                  </dt>
                  <dd className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                    {primarySym}={result.G.toFixed(3)} / {orthogonalSym}={result.G_orth.toFixed(3)}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <>
              <h4 className="mb-3 border-b border-slate-100 pb-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-white">
                二、低矮建築物簡化法係數與基底風力（2.13 節）
              </h4>
              <dl className="space-y-1.5">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">表 2.23 高度地況係數 λ</dt>
                  <dd className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                    {result.lambda.toFixed(4)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">[I·V₁₀(C)]²</dt>
                  <dd className="font-mono">{result.IV2.toFixed(2)} (m/s)²</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">X 向順風 / 橫風基底剪力</dt>
                  <dd className="font-mono">
                    {fmtForce(result.base_shear_D)} / {fmtForce(result.crosswind.base_shear_L)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Y 向順風 / 橫風基底剪力</dt>
                  <dd className="font-mono">
                    {fmtForce(result.directions.orthogonal.base_shear_D)} /{' '}
                    {fmtForce(result.crosswind_orthogonal.base_shear_L)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">控制底部扭矩 T（式 2.30）</dt>
                  <dd className="font-mono font-semibold text-violet-700 dark:text-violet-400">
                    {fmtMoment(result.torsion.base_torsion)}
                  </dd>
                </div>
              </dl>
            </>
          )}
        </section>
      </div>

      {/* X & Y Direction Summary + Roof & Parapet */}
      {!(result.method === 'general' && result.open_structure) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h4 className="mb-3 border-b border-slate-100 pb-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-white">
              三、X／Y 兩正交方向基底設計風力彙整
            </h4>
            <div className="space-y-3">
              {(
                [
                  {
                    label: `X 向來風（迎風寬 B=${inp.B}m，深 L=${inp.L}m）`,
                    dir: result.directions?.primary,
                    cw: result.crosswind,
                    tor: result.torsion,
                  },
                  {
                    label: `Y 向來風（迎風寬=${inp.L}m，深=${inp.B}m）`,
                    dir: result.directions?.orthogonal,
                    cw: result.crosswind_orthogonal,
                    tor: result.torsion_orthogonal,
                  },
                ] as const
              ).map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="mb-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    {item.label}
                  </div>
                  {'cp_windward' in (item.dir ?? {}) &&
                    (item.dir as { cp_windward?: number; cp_leeward?: number; width: number; depth: number })
                      .cp_windward !== undefined && (
                      <div className="mb-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        表 2.4：L/B ={' '}
                        {(
                          (item.dir as { depth: number; width: number }).depth /
                          (item.dir as { depth: number; width: number }).width
                        ).toFixed(2)}
                        ，Cp,w = {(item.dir as { cp_windward?: number }).cp_windward?.toFixed(3)}，Cp,l ={' '}
                        {(item.dir as { cp_leeward?: number }).cp_leeward?.toFixed(3)}
                      </div>
                    )}
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">順風剪力 V_D：</span>
                      <span className="font-mono font-semibold">{fmtForce(item.dir?.base_shear_D)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">橫風剪力 V_L：</span>
                      <span className="font-mono font-semibold">{fmtForce(item.cw?.base_shear_L)}</span>
                    </div>
                    {'overturning_moment_D' in (item.dir ?? {}) && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">傾倒彎矩 M_D：</span>
                        <span className="font-mono">
                          {fmtMoment((item.dir as { overturning_moment_D?: number })?.overturning_moment_D)}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">底部扭矩 T：</span>
                      <span className="font-mono font-semibold">{fmtMoment(item.tor?.base_torsion)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Roof & Parapet */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h4 className="mb-3 border-b border-slate-100 pb-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-white">
              四、屋頂與女兒牆設計風力
            </h4>
            <dl className="space-y-2">
              {result.method === 'general' && result.roof && (
                result.roof.type === '平屋頂' ? (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">平屋頂外風壓係數 Cp（表 2.5）</dt>
                      <dd className="font-mono">{result.roof.Cp.toFixed(3)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">控制鉛直力（正向下／負向上）</dt>
                      <dd className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                        {fmtForce(result.roof.governing.force_vertical)}
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">斜屋頂坡度 θ / 垂直屋脊候選 Cp</dt>
                      <dd className="font-mono">
                        {result.roof.theta.toFixed(1)}° · [{result.roof.Cp_perpendicular_candidates.map((v) => v.toFixed(3)).join(', ')}]
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">垂直屋脊控制（水平 / 鉛直）</dt>
                      <dd className="font-mono font-semibold">
                        {fmtForce(result.roof.governing_perpendicular.force_horizontal)} /{' '}
                        {fmtForce(result.roof.governing_perpendicular.force_vertical)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">平行屋脊控制鉛直力（Cp={result.roof.Cp_parallel.toFixed(3)}）</dt>
                      <dd className="font-mono font-semibold">
                        {fmtForce(result.roof.governing_parallel.force_vertical)}
                      </dd>
                    </div>
                  </>
                )
              )}

              {result.method === 'low_rise' && (
                result.roof.type === '平屋頂' ? (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">平屋頂水平風力（2.13.1(2)）</dt>
                      <dd className="font-mono">0.00 tf（水平向為零）</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">平屋頂鉛直向上風力 S_RP（式 2.26）</dt>
                      <dd className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                        {fmtForce(result.roof.S_RP_uplift)}（向上）
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">斜屋頂 Cpc1 / Cpc2 / Cpc3（表 2.24）</dt>
                      <dd className="font-mono">
                        {result.roof.Cpc1.toFixed(3)} / {result.roof.Cpc2.toFixed(3)} / {result.roof.Cpc3.toFixed(3)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">垂直屋脊水平 / 鉛直 S_R（式 2.27）</dt>
                      <dd className="font-mono">
                        {fmtForce(result.roof.S_R_perp_h)} / {fmtForce(result.roof.S_R_perp_v)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500 dark:text-slate-400">平行屋脊鉛直 S_R</dt>
                      <dd className="font-mono">{fmtForce(result.roof.S_R_par_v)}</dd>
                    </div>
                  </>
                )
              )}

              {result.parapet ? (
                <div className="mt-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    屋頂女兒牆設計風力（{result.method === 'general' ? '式 2.3' : '式 2.28'}）
                  </div>
                  {'F_net' in result.parapet ? (
                    <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                      <div>q_p = {result.parapet.q_p.toFixed(2)} kgf/m² · A_p = {result.parapet.A_p.toFixed(2)} m²</div>
                      <div>
                        迎風 {result.parapet.p_windward.toFixed(2)} / 背風 {result.parapet.p_leeward.toFixed(2)} kgf/m²
                      </div>
                      <div className="font-bold text-blue-700 dark:text-sky-400">
                        淨設計風力 F_p = {fmtForce(result.parapet.F_net)}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                      <div>
                        h_p = {result.parapet.h_p.toFixed(2)} m · Kzt(hp) = {result.parapet.Kzt_hp.toFixed(3)}
                      </div>
                      <div className="font-bold text-blue-700 dark:text-sky-400">
                        X 向 S_pL（A_p={result.parapet.A_p.toFixed(2)} m²）= {fmtForce(result.parapet.S_pL)}
                      </div>
                      {result.parapet.S_pL_orth !== undefined && result.parapet.A_p_orth !== undefined && (
                        <div className="font-semibold text-slate-700 dark:text-slate-300">
                          Y 向 S_pL（A_p={result.parapet.A_p_orth.toFixed(2)} m²）= {fmtForce(result.parapet.S_pL_orth)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-slate-400 dark:text-slate-500">未設定女兒牆（高度 = 0 m）。</div>
              )}
            </dl>
          </section>
        </div>
      )}

      {/* Route Consistency Check (General non-open) */}
      {result.method === 'general' && result.route_comparison && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-slate-900 dark:text-white">
              五、逐表面法與 2.2 節解說公式一致性檢核
            </h4>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                result.route_comparison.reference_applicable && result.route_comparison.all_consistent
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {result.route_comparison.reference_applicable
                ? result.route_comparison.all_consistent
                  ? '兩路徑完全一致'
                  : '存在數值差異'
                : '參考比較（採逐表面法）'}
            </span>
          </div>
          <p className="mb-3 text-[11px] text-slate-500 dark:text-slate-400">
            {result.route_comparison.note}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 text-left">檢核項目</th>
                  <th className="px-3 py-2 text-right">逐表面法</th>
                  <th className="px-3 py-2 text-right">2.2 節解說公式</th>
                  <th className="px-3 py-2 text-right">差異 (%)</th>
                  <th className="px-3 py-2 text-center">結果</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(
                  [
                    ['alongwind_primary', 'X 向順風力 (kgf)'],
                    ['alongwind_orthogonal', 'Y 向順風力 (kgf)'],
                    ['crosswind_primary', 'X 向橫風力 (kgf)'],
                    ['crosswind_orthogonal', 'Y 向橫風力 (kgf)'],
                    ['torsion_primary', 'X 向扭矩 (kgf-m)'],
                    ['torsion_orthogonal', 'Y 向扭矩 (kgf-m)'],
                  ] as const
                ).map(([key, label]) => {
                  const m = result.route_comparison!.metrics[key];
                  return (
                    <tr key={key}>
                      <td className="px-3 py-2 font-medium">{label}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {m.surface === null ? '不適用' : m.surface.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {m.explanation === null
                          ? '不適用'
                          : m.explanation.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {m.relative_difference === null
                          ? '—'
                          : `${(m.relative_difference * 100).toFixed(4)}%`}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {m.surface === null ? '不適用' : m.consistent ? '一致' : '差異'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Section 2.12 Load Combination Interactive Helper */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <Scale className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <span>第 2.12 節結構效應組合公式與試算器</span>
          </div>
          <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-sky-300">
            W = max&#123;W₁, W₂&#125;
          </span>
        </div>

        <div className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
          <div>• 載重組合 1（X 向）：&#123;W_Dx, W_Lx, W_Tx&#125; → W₁；載重組合 2（Y 向）：&#123;W_Dy, W_Ly, W_Ty&#125; → W₂</div>
          <div>• 精確式（SRSS）：W₁,₂ = W̄_D + √[(Ŵ_D − W̄_D)² + (Ŵ_L + Ŵ_T)²]</div>
          <div>• 線性化式（動態效應相近時）：W₁,₂ = Ŵ_D·[1/(1.128G) + 0.7(1.128G − 1)/(1.128G)] + 0.7(Ŵ_L + Ŵ_T)</div>
        </div>

        {/* X / Y 線性化組合係數速查（供結構分析軟體輸入） */}
        {!(result.method === 'general' && result.open_structure) && (
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-200">載重組合 1（X 向來風）</span>
                <span className="font-mono">{gLabelPrimary}</span>
              </div>
              <div className="mt-1 font-mono text-[11px] font-semibold text-blue-700 dark:text-sky-300">
                W₁ = {alphaDx.toFixed(3)}·W_Dx ± 0.700·W_Lx ± 0.700·W_Tx
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-200">載重組合 2（Y 向來風）</span>
                <span className="font-mono">{gLabelOrthogonal}</span>
              </div>
              <div className="mt-1 font-mono text-[11px] font-semibold text-blue-700 dark:text-sky-300">
                W₂ = {alphaDy.toFixed(3)}·W_Dy ± 0.700·W_Ly ± 0.700·W_Ty
              </div>
            </div>
          </div>
        )}

        <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          {result.load_combinations.note}
          {' '}本規範設計風載重不包含質心與勁度中心偏心效應，施加時順風向與橫風向合力應通過建築物斷面幾何中心。
        </p>

        {result.method === 'general' && result.open_structure ? (
          <div className="no-print mt-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            開放式建築物依式 (2.4) 計算設計風力；若有合理分析求得之橫風向與扭轉向效應，請另行依上述 2.12 節公式組合。
          </div>
        ) : (
          <div className="no-print mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                同量綱構件效應互動試算（輸入結構分析求得之單一構件軸力／彎矩／剪力）
              </span>
              <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 text-[11px] dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setComboDirection('primary')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    comboDirection === 'primary'
                      ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  X 向（{result.method === 'general' ? primarySym : 'G'}={gPrimary.toFixed(3)}）
                </button>
                <button
                  type="button"
                  onClick={() => setComboDirection('orthogonal')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    comboDirection === 'orthogonal'
                      ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  Y 向（{result.method === 'general' ? orthogonalSym : 'G'}={gOrthogonal.toFixed(3)}）
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">順風效應 Ŵ_D</label>
                <input
                  type="number"
                  value={effWdHat}
                  onChange={(e) => setEffWdHat(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="text-[10px] text-slate-500">平均順風 W̄_D</label>
                  <button
                    type="button"
                    onClick={() => {
                      const wd = Number(effWdHat);
                      if (Number.isFinite(wd) && gForLinear > 0) {
                        setEffWdBar((wd / (1.128 * gForLinear)).toFixed(2));
                      }
                    }}
                    title="依規範 2.12 關係 W̄_D ≈ Ŵ_D / (1.128G) 估算"
                    className="rounded border border-slate-300 bg-white px-1 text-[9px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    估算
                  </button>
                </div>
                <input
                  type="number"
                  value={effWdBar}
                  onChange={(e) => setEffWdBar(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">橫風效應 Ŵ_L</label>
                <input
                  type="number"
                  value={effWlHat}
                  onChange={(e) => setEffWlHat(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">扭轉效應 Ŵ_T</label>
                <input
                  type="number"
                  value={effWtHat}
                  onChange={(e) => setEffWtHat(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="flex flex-col justify-center rounded border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 dark:border-sky-800 dark:bg-sky-950/50">
                <span className="text-[10px] text-blue-700 dark:text-sky-300">精確 SRSS 組合</span>
                <span className="font-mono text-sm font-bold text-blue-900 dark:text-sky-200">
                  {comboAnalysis ? comboAnalysis.exact.toFixed(2) : '—'}
                </span>
              </div>
              <div className="flex flex-col justify-center rounded border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                <span className="text-[10px] text-slate-500">
                  線性化 ({activeSym}={gForLinear.toFixed(3)})
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                  {comboAnalysis ? comboAnalysis.linear.toFixed(2) : '—'}
                </span>
              </div>
            </div>

            {comboAnalysis && comboAnalysis.warnings.length > 0 && (
              <div className="mt-2.5 rounded-md border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
                <ul className="list-disc space-y-0.5 pl-4">
                  {comboAnalysis.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
