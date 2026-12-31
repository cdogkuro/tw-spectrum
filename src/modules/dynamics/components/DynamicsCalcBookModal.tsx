import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDown,
  FileText,
  Info,
  List,
  Loader2,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { logUsageEvent } from '../../../utils/usageLogger';
import { MathBlock } from '../../frame/components/MathFormula';
import type { DynamicsAnalysisResult, ShearBuildingModel } from '../types/dynamics';
import {
  buildDynamicsCalcBook,
  exportDynamicsCalcBookToPdf,
  exportDynamicsCalcBookToWord,
  serializeDynamicsCalcBookToMarkdown,
  type DynamicsCalcBookBlock,
} from '../utils/dynamicsCalcBook';
import { buildDynamicsReportCharts } from '../utils/dynamicsChartSvg';

interface DynamicsCalcBookModalProps {
  open: boolean;
  model: ShearBuildingModel;
  result: DynamicsAnalysisResult;
  activeRecordName?: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

interface TocItem {
  blockIndex: number;
  level: 1 | 2;
  text: string;
}

function getBlockSearchableText(block: DynamicsCalcBookBlock): string {
  switch (block.kind) {
    case 'h1':
    case 'h2':
    case 'h3':
    case 'paragraph':
      return block.text;
    case 'formula':
      return `${block.label ?? ''} ${block.plain}`;
    case 'kvGrid':
      return block.items.map((it) => `${it.label} ${it.value}`).join(' ');
    case 'table':
      return [
        block.title ?? '',
        block.headers.join(' '),
        ...block.rows.map((r) => r.join(' ')),
      ].join(' ');
    case 'callout':
      return `${block.title} ${block.lines.join(' ')}`;
  }
}

function highlightMatches(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length === 1) return text;
  const lowerQ = q.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQ ? (
      <mark key={idx} className="rounded bg-amber-200 px-0.5 text-slate-950">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const DynamicsCalcBookModal: React.FC<DynamicsCalcBookModalProps> = ({
  open,
  model,
  result,
  activeRecordName,
  onClose,
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchPos, setActiveMatchPos] = useState(0);
  const [showToc, setShowToc] = useState(true);
  const [activeTocIdx, setActiveTocIdx] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const blockRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const copiedTimerRef = useRef<number | null>(null);

  const book = useMemo(
    () => (open ? buildDynamicsCalcBook(model, result, activeRecordName) : null),
    [open, model, result, activeRecordName]
  );

  const { tocItems, chapterRanges } = useMemo(() => {
    if (!book) return { tocItems: [] as TocItem[], chapterRanges: new Map<number, { start: number; end: number }>() };
    const toc: TocItem[] = [];
    const h1Indices: number[] = [];
    book.blocks.forEach((b, idx) => {
      if (b.kind === 'h1') {
        toc.push({ blockIndex: idx, level: 1, text: b.text });
        h1Indices.push(idx);
      } else if (b.kind === 'h2') {
        toc.push({ blockIndex: idx, level: 2, text: b.text });
      }
    });
    const ranges = new Map<number, { start: number; end: number }>();
    h1Indices.forEach((startIdx, i) => {
      const nextStart = i + 1 < h1Indices.length ? h1Indices[i + 1] : book.blocks.length;
      ranges.set(startIdx, { start: startIdx, end: nextStart });
    });
    return { tocItems: toc, chapterRanges: ranges };
  }, [book]);

  const matchedBlockIndices = useMemo(() => {
    if (!book) return [] as number[];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const indices: number[] = [];
    book.blocks.forEach((b, idx) => {
      if (getBlockSearchableText(b).toLowerCase().includes(q)) {
        indices.push(idx);
      }
    });
    return indices;
  }, [book, searchQuery]);

  useEffect(() => {
    setActiveMatchPos(0);
  }, [searchQuery]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportingWord && !exportingPdf) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exportingWord, exportingPdf, onClose]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  if (!open || !book) return null;

  const scrollToBlock = (blockIndex: number) => {
    const el = blockRefs.current.get(blockIndex);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const jumpMatch = (delta: number) => {
    if (matchedBlockIndices.length === 0) return;
    const nextPos =
      (activeMatchPos + delta + matchedBlockIndices.length) % matchedBlockIndices.length;
    setActiveMatchPos(nextPos);
    scrollToBlock(matchedBlockIndices[nextPos]);
  };

  const handleCopyText = async (key: string, text: string, successMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1800);
      onToast(successMsg);
    } catch {
      onToast('瀏覽器不支援剪貼簿複製，請改用下載 Word 功能');
    }
  };

  const handleDownloadWord = async () => {
    try {
      setExportingWord(true);
      const charts = await buildDynamicsReportCharts(model, result, book.projectName);
      await exportDynamicsCalcBookToWord(book, charts);
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'dynamics',
        detail: `匯出結構動力學完整計算書 Word（${book.title}）`,
      });
      onToast('已匯出結構動力學完整計算書 Word (.docx，含 300 DPI 圖表)');
    } catch {
      onToast('Word 計算書匯出失敗，請重試');
    } finally {
      setExportingWord(false);
    }
  };

  const handleDownloadPdf = async () => {
    try {
      setExportingPdf(true);
      const charts = await buildDynamicsReportCharts(model, result, book.projectName);
      await exportDynamicsCalcBookToPdf(book, charts);
      void logUsageEvent({
        action: 'export_pdf',
        moduleId: 'dynamics',
        detail: `匯出結構動力學完整計算書 PDF（${book.title}）`,
      });
      onToast('已匯出結構動力學完整計算書 PDF (.pdf，含 300 DPI 圖表)');
    } catch {
      onToast('PDF 計算書匯出失敗，請重試');
    } finally {
      setExportingPdf(false);
    }
  };

  const activeMatchedBlockIndex =
    matchedBlockIndices.length > 0 ? matchedBlockIndices[activeMatchPos] : -1;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/75 backdrop-blur-xs print:static print:inset-auto print:block print:bg-white print:backdrop-blur-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dynamics-calc-book-title"
    >
      {/* Top Toolbar */}
      <header className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white dark:bg-sky-600">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2
              id="dynamics-calc-book-title"
              className="truncate text-sm font-bold text-slate-950 dark:text-white"
            >
              {book.title}
            </h2>
            <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {book.stats.chapterCount} 章 · {book.stats.formulaCount} 組詳解算式 ·{' '}
              {book.stats.tableCount} 份數據表 · {book.subtitle}
            </p>
          </div>
        </div>

        {/* Search + Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Search box */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') jumpMatch(e.shiftKey ? -1 : 1);
              }}
              placeholder="搜尋公式、樓層、振態…"
              className="w-36 bg-transparent px-1.5 text-xs text-slate-900 outline-none placeholder:text-slate-400 sm:w-44 dark:text-slate-100"
            />
            {searchQuery.trim() && (
              <span className="mr-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {matchedBlockIndices.length > 0
                  ? `${activeMatchPos + 1}/${matchedBlockIndices.length}`
                  : '0/0'}
              </span>
            )}
            <button
              type="button"
              onClick={() => jumpMatch(-1)}
              disabled={matchedBlockIndices.length === 0}
              aria-label="上一筆搜尋結果"
              className="rounded p-0.5 text-slate-500 hover:bg-slate-200 disabled:opacity-35 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => jumpMatch(1)}
              disabled={matchedBlockIndices.length === 0}
              aria-label="下一筆搜尋結果"
              className="rounded p-0.5 text-slate-500 hover:bg-slate-200 disabled:opacity-35 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowToc((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
              showToc
                ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">目錄</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void handleCopyText(
                'full-md',
                serializeDynamicsCalcBookToMarkdown(book),
                '已複製完整計算書（Markdown 純文字格式）'
              )
            }
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            {copiedKey === 'full-md' ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">複製全文</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">列印</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={exportingPdf || exportingWord}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-500 cursor-pointer"
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            <span>{exportingPdf ? '產生 PDF…' : '下載 PDF'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadWord()}
            disabled={exportingWord || exportingPdf}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
          >
            {exportingWord ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileDown className="h-3.5 w-3.5" />
            )}
            <span>{exportingWord ? '產生 Word…' : '下載 Word'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="關閉計算書閱覽視窗"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Body: Left TOC Sidebar + Right A4 Document Viewport */}
      <div className="flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible">
        {showToc && (
          <aside className="no-print hidden w-72 shrink-0 flex-col border-r border-slate-200 bg-slate-50/95 md:flex dark:border-slate-800 dark:bg-slate-950/90">
            <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:text-slate-300">
              計算書章節目錄（點擊快速跳轉）
            </div>
            <nav className="flex-1 overflow-y-auto p-2 space-y-0.5 text-xs">
              {tocItems.map((item) => {
                const isActive = activeTocIdx === item.blockIndex;
                return (
                  <button
                    key={item.blockIndex}
                    type="button"
                    onClick={() => {
                      setActiveTocIdx(item.blockIndex);
                      scrollToBlock(item.blockIndex);
                    }}
                    className={`block w-full rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      item.level === 1
                        ? 'font-bold text-slate-900 dark:text-slate-100'
                        : 'pl-5 font-normal text-slate-600 dark:text-slate-400'
                    } ${
                      isActive
                        ? 'bg-blue-100/80 text-blue-800 dark:bg-sky-950 dark:text-sky-300'
                        : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="line-clamp-2 leading-snug">{item.text}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        )}

        {/* A4 Paper Scroll Area */}
        <div className="flex-1 overflow-y-auto bg-slate-200/80 p-3 sm:p-6 dark:bg-slate-950 print:overflow-visible print:bg-white print:p-0">
          <article className="mx-auto max-w-[960px] rounded-xl border border-slate-300 bg-white px-5 py-7 shadow-lg sm:px-10 sm:py-10 dark:border-slate-800 dark:bg-slate-900 print:max-w-none print:rounded-none print:border-0 print:px-4 print:py-2 print:shadow-none">
            {/* Formal Calculation Book Cover Header */}
            <div className="border-b-2 border-slate-900 pb-5 text-center dark:border-slate-200">
              <div className="text-[11px] font-semibold tracking-widest text-blue-700 uppercase dark:text-sky-400">
                STRUCTURAL DYNAMICS &amp; RESPONSE SPECTRUM CALCULATION REPORT
              </div>
              <h1 className="mt-1.5 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl dark:text-white">
                {book.title}
              </h1>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                <span>{book.subtitle}</span>
                <span>·</span>
                <span>產出時間：{book.generatedAtText}</span>
              </div>
            </div>

            {/* Blocks */}
            <div className="mt-6 space-y-4">
              {book.blocks.map((block, idx) => {
                const isSearchFocus = idx === activeMatchedBlockIndex;
                const highlightRing = isSearchFocus
                  ? 'ring-2 ring-amber-400 rounded-lg p-1.5 -m-1.5 bg-amber-50/40 dark:bg-amber-950/20'
                  : '';

                return (
                  <div
                    key={idx}
                    ref={(el) => {
                      if (el) blockRefs.current.set(idx, el);
                      else blockRefs.current.delete(idx);
                    }}
                    className={`scroll-mt-4 ${highlightRing}`}
                  >
                    {block.kind === 'h1' && (
                      <div className="mt-8 flex items-center justify-between gap-2 border-b-2 border-blue-600 pb-2 first:mt-0 dark:border-sky-500">
                        <h2 className="text-base font-extrabold text-blue-950 sm:text-lg dark:text-sky-200">
                          {highlightMatches(block.text, searchQuery)}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            const range = chapterRanges.get(idx);
                            if (!range) return;
                            void handleCopyText(
                              `ch-${idx}`,
                              serializeDynamicsCalcBookToMarkdown(book, range),
                              `已複製「${block.text}」`
                            );
                          }}
                          className="no-print inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                        >
                          {copiedKey === `ch-${idx}` ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>複製本章</span>
                        </button>
                      </div>
                    )}

                    {block.kind === 'h2' && (
                      <h3 className="mt-5 text-sm font-bold text-slate-900 sm:text-base dark:text-white">
                        {highlightMatches(block.text, searchQuery)}
                      </h3>
                    )}

                    {block.kind === 'h3' && (
                      <h4 className="mt-3 text-xs font-bold text-slate-700 sm:text-sm dark:text-slate-200">
                        {highlightMatches(block.text, searchQuery)}
                      </h4>
                    )}

                    {block.kind === 'paragraph' && (
                      <p className="text-xs leading-relaxed text-slate-700 sm:text-[13px] dark:text-slate-300">
                        {highlightMatches(block.text, searchQuery)}
                      </p>
                    )}

                    {block.kind === 'formula' && (
                      <div className="rounded-lg border border-slate-200 border-l-4 border-l-blue-600 bg-slate-50/80 px-3.5 py-2.5 dark:border-slate-800 dark:border-l-sky-500 dark:bg-slate-950/60">
                        {block.label && (
                          <div className="mb-1.5 text-[11px] font-bold text-blue-800 dark:text-sky-300">
                            ▸ {highlightMatches(block.label, searchQuery)}
                          </div>
                        )}
                        <div className="overflow-x-auto">
                          <MathBlock tex={block.tex} />
                        </div>
                      </div>
                    )}

                    {block.kind === 'kvGrid' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {block.items.map((item, kIdx) => (
                          <div
                            key={kIdx}
                            className="flex flex-col rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50"
                          >
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {highlightMatches(item.label, searchQuery)}
                            </span>
                            <span
                              className={`mt-0.5 font-mono text-xs font-bold ${
                                item.highlight === 'primary'
                                  ? 'text-blue-700 dark:text-sky-400'
                                  : item.highlight === 'amber'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : item.highlight === 'ok'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : item.highlight === 'ng'
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {highlightMatches(item.value, searchQuery)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {block.kind === 'table' && (
                      <div className="space-y-1.5">
                        {block.title && (
                          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            {highlightMatches(block.title, searchQuery)}
                          </div>
                        )}
                        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                          <table className="w-full border-collapse text-[11px] sm:text-xs">
                            <thead>
                              <tr className="bg-slate-900 text-white dark:bg-slate-800">
                                {block.headers.map((h, cIdx) => {
                                  const isRight = block.alignRightCols?.includes(cIdx);
                                  return (
                                    <th
                                      key={cIdx}
                                      className={`px-2.5 py-2 font-semibold whitespace-nowrap ${
                                        isRight ? 'text-right' : 'text-left'
                                      }`}
                                    >
                                      {highlightMatches(h, searchQuery)}
                                    </th>
                                  );
                                })}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {block.rows.map((row, rIdx) => {
                                const isLastHl =
                                  block.highlightLastRow && rIdx === block.rows.length - 1;
                                return (
                                  <tr
                                    key={rIdx}
                                    className={
                                      isLastHl
                                        ? 'bg-blue-50/90 font-bold text-slate-950 dark:bg-sky-950/50 dark:text-white'
                                        : rIdx % 2 === 1
                                          ? 'bg-slate-50/60 dark:bg-slate-950/30'
                                          : 'bg-white dark:bg-slate-900'
                                    }
                                  >
                                    {row.map((cell, cIdx) => {
                                      const isRight = block.alignRightCols?.includes(cIdx);
                                      const isOk = cell.includes('● OK') || cell.includes('● 符合') || cell.includes('● 已滿足');
                                      const isNg = cell.includes('✖ NG') || cell.includes('✖ 超過') || cell.includes('✖ 需增');
                                      return (
                                        <td
                                          key={cIdx}
                                          className={`px-2.5 py-1.5 tabular-nums whitespace-nowrap ${
                                            isRight ? 'text-right font-mono' : 'text-left'
                                          } ${
                                            cIdx === 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : ''
                                          } ${
                                            isOk
                                              ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                              : isNg
                                                ? 'font-bold text-rose-700 dark:text-rose-400'
                                                : 'text-slate-700 dark:text-slate-300'
                                          }`}
                                        >
                                          {highlightMatches(cell, searchQuery)}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {block.kind === 'callout' && (
                      <div
                        className={`rounded-lg border px-4 py-3 text-xs ${
                          block.tone === 'ok'
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-200'
                            : block.tone === 'warning'
                              ? 'border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200'
                              : 'border-blue-200 bg-blue-50/70 text-blue-950 dark:border-sky-800/70 dark:bg-sky-950/30 dark:text-sky-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold">
                          {block.tone === 'ok' ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : block.tone === 'warning' ? (
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          ) : (
                            <Info className="h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
                          )}
                          <span>{highlightMatches(block.title, searchQuery)}</span>
                        </div>
                        <ul className="mt-1.5 list-disc space-y-1 pl-5 leading-relaxed">
                          {block.lines.map((l, li) => (
                            <li key={li}>{highlightMatches(l, searchQuery)}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Engineering Sign-Off Footer */}
            <footer className="mt-10 border-t border-slate-300 pt-5 dark:border-slate-700">
              <div className="grid grid-cols-3 gap-4 text-center text-xs text-slate-600 dark:text-slate-400">
                <div className="rounded-lg border border-slate-200 py-3 dark:border-slate-800">
                  <div className="text-[11px] text-slate-400">計算 / 建模</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 mx-4 pt-1 text-[10px] dark:border-slate-700">
                    日期：{book.generatedAtText.split(' ')[0]}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 py-3 dark:border-slate-800">
                  <div className="text-[11px] text-slate-400">複核工程師</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 mx-4 pt-1 text-[10px] dark:border-slate-700">
                    簽章：
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 py-3 dark:border-slate-800">
                  <div className="text-[11px] text-slate-400">結構技師核簽</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 mx-4 pt-1 text-[10px] dark:border-slate-700">
                    簽章：
                  </div>
                </div>
              </div>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );
};
