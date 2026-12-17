import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileDown,
  FileText,
  List,
  Loader2,
  Search,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  SteelReportPreviewBlock,
  SteelReportPreviewDocument,
} from '../utils/steelReportExport';
import type { PdfCellAlign, PdfKpiItem } from '../../../utils/hiresReportEngine';

interface SteelReportPreviewModalProps {
  open: boolean;
  doc: SteelReportPreviewDocument | null;
  exportingWord: boolean;
  exportingPdf: boolean;
  onExportWord: () => void;
  onExportPdf: () => void;
  onClose: () => void;
}

function getAlignClass(align: PdfCellAlign | undefined): string {
  if (align === 'right') return 'text-right';
  if (align === 'center') return 'text-center';
  return 'text-left';
}

function getKpiAccentClasses(accent: PdfKpiItem['accent']): {
  border: string;
  value: string;
} {
  switch (accent) {
    case 'emerald':
      return { border: 'border-emerald-200 bg-emerald-50/50', value: 'text-emerald-700' };
    case 'rose':
      return { border: 'border-rose-200 bg-rose-50/50', value: 'text-rose-700' };
    case 'amber':
      return { border: 'border-amber-200 bg-amber-50/50', value: 'text-amber-700' };
    case 'navy':
      return { border: 'border-slate-300 bg-slate-50', value: 'text-slate-900' };
    case 'blue':
    default:
      return { border: 'border-blue-200 bg-blue-50/50', value: 'text-blue-700' };
  }
}

function highlightText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rounded bg-amber-200 px-0.5 text-slate-950">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function blockContainsQuery(block: SteelReportPreviewBlock, qLower: string): boolean {
  if (!qLower) return false;
  switch (block.kind) {
    case 'paramTable':
      return block.rows.some((r) => r.some((cell) => cell.toLowerCase().includes(qLower)));
    case 'svgChart':
      return (
        block.caption.toLowerCase().includes(qLower) ||
        block.subCaption.toLowerCase().includes(qLower)
      );
    case 'calcSteps':
      return block.steps.some(
        (s) =>
          s.step.toLowerCase().includes(qLower) ||
          s.title.toLowerCase().includes(qLower) ||
          s.codeRef.toLowerCase().includes(qLower) ||
          s.formula.toLowerCase().includes(qLower) ||
          s.substitution.toLowerCase().includes(qLower) ||
          s.result.toLowerCase().includes(qLower)
      );
    case 'dataTable':
      return (
        block.headers.some((h) => h.toLowerCase().includes(qLower)) ||
        block.rows.some((r) => r.some((cell) => cell.toLowerCase().includes(qLower)))
      );
  }
}

export const SteelReportPreviewModal: React.FC<SteelReportPreviewModalProps> = ({
  open,
  doc,
  exportingWord,
  exportingPdf,
  onExportWord,
  onExportPdf,
  onClose,
}) => {
  const [showToc, setShowToc] = useState(true);
  const [zoomPct, setZoomPct] = useState(100);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [activeSectionId, setActiveSectionId] = useState<string>('cover');

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Reset scroll & search when reopened or tab changes
  useEffect(() => {
    if (open) {
      setSearchQuery('');
      setActiveMatchIdx(0);
      setActiveSectionId('cover');
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    }
  }, [open, doc?.targetTab]);

  // Compute sections matching search query
  const matchedSectionIds = useMemo(() => {
    if (!doc) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: string[] = [];
    const coverText = `${doc.reportHeading} ${doc.projectName} ${doc.codeBasis} ${doc.subHeader} ${doc.sectionBannerTitle}`.toLowerCase();
    if (coverText.includes(q)) {
      matches.push('cover');
    }
    for (const sec of doc.sections) {
      if (
        sec.title.toLowerCase().includes(q) ||
        sec.blocks.some((b) => blockContainsQuery(b, q))
      ) {
        matches.push(sec.id);
      }
    }
    return matches;
  }, [doc, searchQuery]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const el = sectionRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleStepMatch = (dir: 1 | -1) => {
    if (matchedSectionIds.length === 0) return;
    const nextIdx = (activeMatchIdx + dir + matchedSectionIds.length) % matchedSectionIds.length;
    setActiveMatchIdx(nextIdx);
    scrollToSection(matchedSectionIds[nextIdx]);
  };

  // Pre-encode SVG charts safely as data URIs (avoids raw HTML injection, stays crisp at any zoom)
  const encodedCharts = useMemo(() => {
    const map = new Map<string, string>();
    if (!doc) return map;
    for (const sec of doc.sections) {
      sec.blocks.forEach((b, idx) => {
        if (b.kind === 'svgChart') {
          map.set(`${sec.id}-${idx}`, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(b.svg)}`);
        }
      });
    }
    return map;
  }, [doc]);

  if (!open || !doc) return null;

  const busy = exportingWord || exportingPdf;
  const sheetWidthPx = Math.round(820 * (zoomPct / 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-2 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="steel-report-preview-title"
      onClick={onClose}
    >
      <div
        className="flex h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-2xl dark:border-[#212c3d] dark:bg-[#090c10]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Preview Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-2.5 dark:border-[#212c3d] dark:bg-[#0f141c]">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-[#2563eb] dark:text-[#38bdf8]" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="steel-report-preview-title"
                  className="truncate text-sm font-bold text-slate-950 dark:text-[#f1f5f9]"
                >
                  設計計算書預覽
                </h2>
                <span className="hidden text-xs text-slate-500 sm:inline dark:text-[#8494a7]">
                  {doc.tabLabel} · {doc.designMethod} ·{' '}
                  <span
                    className={
                      doc.overallPass
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : 'font-semibold text-rose-700 dark:text-rose-400'
                    }
                  >
                    {doc.overallPass ? 'PASS' : 'NG'}
                  </span>
                </span>
              </div>
              <div className="hidden truncate font-mono text-[10.5px] text-slate-500 md:block dark:text-[#8494a7]">
                {doc.fileNameBase}.docx / .pdf · 與匯出之 Word 及 PDF 內容完全同步
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Search Box */}
            <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-[#212c3d] dark:bg-[#090c10]">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleStepMatch(e.shiftKey ? -1 : 1);
                  }
                }}
                placeholder="搜尋公式、條文、數據…"
                className="w-32 bg-transparent px-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 sm:w-40 dark:text-[#f1f5f9]"
              />
              {searchQuery.trim() && (
                <div className="flex items-center gap-0.5 text-[10px] text-slate-500">
                  <span className="font-mono tabular-nums">
                    {matchedSectionIds.length > 0
                      ? `${activeMatchIdx + 1}/${matchedSectionIds.length}`
                      : '0'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepMatch(-1)}
                    disabled={matchedSectionIds.length === 0}
                    className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-[#1e293b]"
                    aria-label="上一筆搜尋結果"
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepMatch(1)}
                    disabled={matchedSectionIds.length === 0}
                    className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-[#1e293b]"
                    aria-label="下一筆搜尋結果"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {/* TOC Toggle */}
            <button
              type="button"
              onClick={() => setShowToc((v) => !v)}
              className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showToc
                  ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-600/60 dark:bg-sky-950/50 dark:text-sky-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1]'
              }`}
              title="顯示或隱藏左側章節目錄"
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">目錄</span>
            </button>

            {/* Zoom Controls */}
            <div className="hidden items-center overflow-hidden rounded-md border border-slate-200 bg-white sm:inline-flex dark:border-[#212c3d] dark:bg-[#151c27]">
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.max(75, z - 10))}
                disabled={zoomPct <= 75}
                className="flex h-8 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-[#cbd5e1] dark:hover:bg-[#1f2937]"
                aria-label="縮小檢視"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPct(100)}
                className="h-8 border-x border-slate-200 px-2 font-mono text-[11px] font-semibold tabular-nums text-slate-700 hover:bg-slate-50 dark:border-[#212c3d] dark:text-[#f1f5f9] dark:hover:bg-[#1f2937]"
                title="重設為 100%"
              >
                {zoomPct}%
              </button>
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.min(130, z + 10))}
                disabled={zoomPct >= 130}
                className="flex h-8 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-[#cbd5e1] dark:hover:bg-[#1f2937]"
                aria-label="放大檢視"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Direct Export Actions */}
            <button
              type="button"
              disabled={busy}
              onClick={onExportWord}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap shrink-0"
            >
              {exportingWord ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              <span>匯出 Word</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={onExportPdf}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#2563eb] px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {exportingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
              <span>匯出 PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="關閉計算書預覽視窗"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#94a3b8] dark:hover:bg-[#1e293b] dark:hover:text-white shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body: Left Chapter TOC + Right Scrollable A4 Paper Preview */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {showToc && (
            <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex dark:border-[#212c3d] dark:bg-[#0f141c]">
              <div className="border-b border-slate-100 px-3.5 py-2.5 text-[11px] font-bold text-slate-600 dark:border-[#1c2636] dark:text-[#94a3b8]">
                計算書章節目錄
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto p-2">
                <button
                  type="button"
                  onClick={() => scrollToSection('cover')}
                  className={`w-full rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                    activeSectionId === 'cover'
                      ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-[#94a3b8] dark:hover:bg-[#151c27] dark:hover:text-[#f1f5f9]'
                  }`}
                >
                  封面摘要與檢核指標
                </button>
                {doc.sections.map((sec) => {
                  const isMatch = matchedSectionIds.includes(sec.id);
                  const active = activeSectionId === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => scrollToSection(sec.id)}
                      className={`w-full rounded-md px-2.5 py-2 text-left text-xs leading-snug transition-colors ${
                        active
                          ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300'
                          : isMatch
                            ? 'bg-amber-50 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-[#94a3b8] dark:hover:bg-[#151c27] dark:hover:text-[#f1f5f9]'
                      }`}
                    >
                      {sec.title}
                    </button>
                  );
                })}
              </nav>
              <div className="border-t border-slate-100 px-3.5 py-2.5 text-[10.5px] leading-relaxed text-slate-500 dark:border-[#1c2636] dark:text-[#64748b]">
                共 {doc.sections.length} 個章節 · 按 <span className="font-mono font-semibold">Esc</span> 可快速關閉預覽
              </div>
            </aside>
          )}

          {/* Scrollable A4 Document Canvas */}
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-auto bg-slate-200/80 p-3 sm:p-6 dark:bg-[#080b10]"
          >
            {/* A4 White Engineering Paper Sheet */}
            <article
              style={{ maxWidth: `${sheetWidthPx}px` }}
              className="mx-auto w-full rounded-md border border-slate-300/90 bg-white text-slate-900 shadow-lg dark:border-slate-700/70"
            >
              {/* Report Cover Header Banner */}
              <div
                ref={(el) => {
                  sectionRefs.current['cover'] = el;
                }}
                className="rounded-t-md border-b-4 border-[#38bdf8] bg-[#0f172a] px-6 py-5 text-white sm:px-8 sm:py-6"
              >
                <div className="font-mono text-[10.5px] font-semibold tracking-wider text-[#7dd3fc]">
                  {doc.englishBadge}
                </div>
                <h1 className="mt-1.5 text-lg font-bold leading-snug text-white sm:text-xl">
                  {highlightText(doc.reportHeading, searchQuery)}
                </h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-blue-100">
                  <span>專案名稱：{highlightText(doc.projectName, searchQuery)}</span>
                  <span aria-hidden="true">·</span>
                  <span>分頁項目：{doc.tabLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>設計法：{doc.designMethod}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">日期：{doc.dateStr}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">版本：{doc.appVersion}</span>
                </div>
              </div>

              <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-7">
                {/* Code Basis & Overall Verdict Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-slate-900">
                      規範依據：{highlightText(doc.codeBasis, searchQuery)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-600">
                      {highlightText(doc.subHeader, searchQuery)}
                    </div>
                  </div>
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-xs font-bold ${
                      doc.overallPass
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-rose-300 bg-rose-50 text-rose-700'
                    }`}
                  >
                    {doc.overallPass ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <XCircle className="h-4 w-4" />
                    )}
                    <span>綜合判定：{doc.overallPass ? 'PASS（符合規範）' : 'NG（不符規範）'}</span>
                  </div>
                </div>

                {/* 4-Column Executive KPI Strip */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {doc.kpis.map((kpi, idx) => {
                    const cls = getKpiAccentClasses(kpi.accent);
                    return (
                      <div
                        key={idx}
                        className={`rounded-md border px-3 py-2.5 ${cls.border}`}
                      >
                        <div className="text-[10.5px] font-medium text-slate-600">
                          {kpi.label}
                        </div>
                        <div className={`mt-1 font-mono text-base font-bold tabular-nums ${cls.value}`}>
                          {kpi.value}
                        </div>
                        {kpi.sub && (
                          <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                            {kpi.sub}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Active Tab Chapter Banner */}
                <div className="rounded border-b-2 border-[#38bdf8] bg-[#1e3a8a] px-4 py-2.5 text-sm font-bold text-white">
                  {highlightText(doc.sectionBannerTitle, searchQuery)}
                </div>

                {/* Ordered Report Sections */}
                {doc.sections.map((sec) => (
                  <section
                    key={sec.id}
                    ref={(el) => {
                      sectionRefs.current[sec.id] = el;
                    }}
                    className="space-y-3 scroll-mt-4"
                  >
                    <h3 className="border-b border-blue-200 pb-1.5 text-[13.5px] font-bold text-[#1d4ed8]">
                      {highlightText(sec.title, searchQuery)}
                    </h3>

                    {sec.blocks.map((block, bIdx) => {
                      if (block.kind === 'paramTable') {
                        return (
                          <div key={bIdx} className="overflow-x-auto rounded border border-slate-300">
                            <table className="w-full border-collapse text-[11.5px]">
                              <tbody className="divide-y divide-slate-200">
                                {block.rows.map((row, rIdx) => (
                                  <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}>
                                    <td className="w-[21%] border-r border-slate-200 bg-slate-100/80 px-2.5 py-1.5 font-semibold text-slate-700">
                                      {highlightText(row[0] ?? '', searchQuery)}
                                    </td>
                                    <td className="w-[29%] border-r border-slate-200 px-2.5 py-1.5 font-mono tabular-nums text-slate-900">
                                      {highlightText(row[1] ?? '', searchQuery)}
                                    </td>
                                    <td className="w-[21%] border-r border-slate-200 bg-slate-100/80 px-2.5 py-1.5 font-semibold text-slate-700">
                                      {highlightText(row[2] ?? '', searchQuery)}
                                    </td>
                                    <td className="w-[29%] px-2.5 py-1.5 font-mono tabular-nums text-slate-900">
                                      {highlightText(row[3] ?? '', searchQuery)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }

                      if (block.kind === 'svgChart') {
                        const dataUri = encodedCharts.get(`${sec.id}-${bIdx}`);
                        return (
                          <figure
                            key={bIdx}
                            className="overflow-hidden rounded border border-slate-300 bg-white p-3"
                          >
                            {dataUri && (
                              <img
                                src={dataUri}
                                alt={block.caption}
                                className="mx-auto h-auto max-w-full"
                              />
                            )}
                            <figcaption className="mt-2.5 border-t border-slate-200 pt-2 text-center">
                              <div className="text-[11.5px] font-bold text-slate-900">
                                {highlightText(block.caption, searchQuery)}
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-slate-500">
                                {highlightText(block.subCaption, searchQuery)}
                              </div>
                            </figcaption>
                          </figure>
                        );
                      }

                      if (block.kind === 'calcSteps') {
                        return (
                          <div key={bIdx} className="space-y-2.5">
                            {block.steps.map((st, sIdx) => (
                              <div
                                key={sIdx}
                                className="rounded border border-slate-300 bg-white"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-3 py-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded bg-[#1e3a8a] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-white">
                                      {highlightText(st.step, searchQuery)}
                                    </span>
                                    <span className="text-xs font-bold text-slate-900">
                                      {highlightText(st.title, searchQuery)}
                                    </span>
                                  </div>
                                  <span className="font-mono text-[10.5px] text-slate-600">
                                    {highlightText(st.codeRef, searchQuery)}
                                  </span>
                                </div>
                                <div className="space-y-1.5 px-3 py-2 text-[11.5px] leading-relaxed">
                                  <div className="text-slate-700">
                                    <span className="font-semibold text-slate-500">規範公式：</span>
                                    <span className="font-mono text-[11px]">
                                      {highlightText(st.formula, searchQuery)}
                                    </span>
                                  </div>
                                  <div className="text-slate-800">
                                    <span className="font-semibold text-slate-500">數值代入：</span>
                                    <span className="font-mono text-[11px] tabular-nums">
                                      {highlightText(st.substitution, searchQuery)}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5">
                                    <div className="font-mono text-[11.5px] font-bold tabular-nums text-slate-900">
                                      計算結果：{highlightText(st.result, searchQuery)}
                                    </div>
                                    {st.pass !== undefined && (
                                      <span
                                        className={`font-mono text-[11px] font-bold ${
                                          st.pass ? 'text-emerald-700' : 'text-rose-700'
                                        }`}
                                      >
                                        {st.pass ? 'PASS' : 'NG'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      }

                      if (block.kind === 'dataTable') {
                        return (
                          <div key={bIdx} className="overflow-x-auto rounded border border-slate-300">
                            <table className="w-full border-collapse text-[11px]">
                              <thead>
                                <tr className="bg-[#0f172a] text-white">
                                  {block.headers.map((h, hIdx) => (
                                    <th
                                      key={hIdx}
                                      className={`border-r border-slate-700 px-2.5 py-2 font-semibold last:border-r-0 ${getAlignClass(
                                        block.alignments[hIdx]
                                      )}`}
                                    >
                                      {highlightText(h, searchQuery)}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {block.rows.map((row, rIdx) => (
                                  <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/75' : 'bg-white'}>
                                    {row.map((cell, cIdx) => {
                                      const isMono = block.monoCols?.includes(cIdx);
                                      const isPass = cell === 'PASS' || cell === 'OK';
                                      const isNg = cell === 'NG';
                                      return (
                                        <td
                                          key={cIdx}
                                          className={`border-r border-slate-200 px-2.5 py-1.5 align-top last:border-r-0 ${getAlignClass(
                                            block.alignments[cIdx]
                                          )} ${isMono ? 'font-mono tabular-nums' : ''} ${
                                            isPass
                                              ? 'font-mono font-bold text-emerald-700'
                                              : isNg
                                                ? 'font-mono font-bold text-rose-700'
                                                : 'text-slate-800'
                                          }`}
                                        >
                                          {highlightText(cell, searchQuery)}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }

                      return null;
                    })}
                  </section>
                ))}

                {/* Formal Engineering Report Footer */}
                <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-3 font-mono text-[10.5px] text-slate-500">
                  <span>
                    結構設計計算書 · {doc.projectName} ({doc.tabLabel})
                  </span>
                  <span>
                    {doc.dateStr} · {doc.appVersion}
                  </span>
                </footer>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  );
};
