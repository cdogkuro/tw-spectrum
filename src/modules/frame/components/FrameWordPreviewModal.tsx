import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDown,
  FileText,
  Hash,
  Image as ImageIcon,
  Info,
  List,
  Loader2,
  Search,
  Table2,
  X,
} from 'lucide-react';
import {
  serializeWordPreviewBlocksToMarkdown,
  type FrameWordPreviewBlock,
  type FrameWordPreviewResult,
} from '../utils/exportFrameWord';

interface FrameWordPreviewModalProps {
  preview: FrameWordPreviewResult;
  exporting: boolean;
  exportingPdf?: boolean;
  onBack: () => void;
  onClose: () => void;
  onDownload: () => void;
  onDownloadPdf?: () => void;
}

interface TocItem {
  blockIndex: number;
  level: 1 | 2;
  text: string;
}

const BLOCK_KIND_LABELS: Record<FrameWordPreviewBlock['kind'], string> = {
  title: '文件標題',
  subtitle: '文件副標',
  h1: '大章節標題',
  h2: '次章節標題',
  body: '說明段落',
  formula: '公式推導',
  warning: '警示區塊',
  callout: '補充說明',
  table: '資料表格',
  image: '附圖',
  footer: '頁尾註記',
};

function getBlockSearchableText(block: FrameWordPreviewBlock): string {
  switch (block.kind) {
    case 'title':
    case 'subtitle':
    case 'h1':
    case 'h2':
    case 'body':
    case 'warning':
    case 'callout':
    case 'footer':
      return block.text;
    case 'formula':
      return `${block.label ? `${block.label}：` : ''}${block.text}`;
    case 'table':
      return [block.headers.join(' '), ...block.rows.map((r) => r.join(' '))].join(' ');
    case 'image':
      return block.title ?? '附圖';
  }
}

function buildBlockReferenceText(
  block: FrameWordPreviewBlock,
  blockNumber: number,
  sectionPath: string
): string {
  const numTag = `#${String(blockNumber).padStart(2, '0')}`;
  const kindLabel = BLOCK_KIND_LABELS[block.kind];
  let contentSnippet = '';
  switch (block.kind) {
    case 'title':
    case 'subtitle':
    case 'h1':
    case 'h2':
    case 'body':
    case 'warning':
    case 'callout':
    case 'footer':
      contentSnippet = block.text;
      break;
    case 'formula':
      contentSnippet = block.label ? `${block.label}：${block.text}` : block.text;
      break;
    case 'table': {
      const previewRows = block.rows.slice(0, 6);
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      const mdLines = [
        `| ${block.headers.map(esc).join(' | ')} |`,
        `| ${block.headers.map(() => '---').join(' | ')} |`,
        ...previewRows.map((r) => `| ${r.map(esc).join(' | ')} |`),
      ];
      if (block.rows.length > 6) {
        mdLines.push(`（共 ${block.rows.length} 列，以上為前 6 列）`);
      }
      contentSnippet = `\n${mdLines.join('\n')}`;
      break;
    }
    case 'image':
      contentSnippet = `${block.title ?? '結構分析附圖'}（${block.width}×${block.height} px）`;
      break;
  }

  return [
    '【Word 匯出修改定位】',
    `章節：${sectionPath || '文件開頭'}`,
    `區塊：${numTag}（${kindLabel}）`,
    `內容：${contentSnippet}`,
  ].join('\n');
}

function highlightText(text: string, query: string): React.ReactNode {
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

export const FrameWordPreviewModal: React.FC<FrameWordPreviewModalProps> = ({
  preview,
  exporting,
  exportingPdf = false,
  onBack,
  onClose,
  onDownload,
  onDownloadPdf,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchPos, setActiveMatchPos] = useState(0);
  const [showBlockNumbers, setShowBlockNumbers] = useState(true);
  const [showToc, setShowToc] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTocIndex, setActiveTocIndex] = useState<number | null>(null);

  const blockRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const copiedTimerRef = useRef<number | null>(null);

  // Build Object URLs for embedded PNG images and clean them up on unmount/change
  const imageUrlMap = useMemo(() => {
    const map = new Map<number, string>();
    preview.blocks.forEach((b, idx) => {
      if (b.kind === 'image' && b.data.length > 0) {
        const blob = new Blob([new Uint8Array(b.data)], { type: 'image/png' });
        map.set(idx, URL.createObjectURL(blob));
      }
    });
    return map;
  }, [preview]);

  useEffect(() => {
    return () => {
      for (const url of imageUrlMap.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [imageUrlMap]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exporting, onClose]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  // Extract Table of Contents, per-block section path, and summary stats
  const { tocItems, sectionPathByBlock, chapterRanges, stats } = useMemo(() => {
    const toc: TocItem[] = [];
    const paths: string[] = [];
    const h1Indices: number[] = [];
    let currentH1 = '';
    let currentH2 = '';
    let formulaCount = 0;
    let tableCount = 0;
    let imageCount = 0;

    preview.blocks.forEach((b, idx) => {
      if (b.kind === 'h1') {
        currentH1 = b.text;
        currentH2 = '';
        toc.push({ blockIndex: idx, level: 1, text: b.text });
        h1Indices.push(idx);
      } else if (b.kind === 'h2') {
        currentH2 = b.text;
        toc.push({ blockIndex: idx, level: 2, text: b.text });
      } else if (b.kind === 'formula') {
        formulaCount++;
      } else if (b.kind === 'table') {
        tableCount++;
      } else if (b.kind === 'image') {
        imageCount++;
      }
      paths.push([currentH1, currentH2].filter(Boolean).join(' > '));
    });

    const ranges = new Map<number, { start: number; end: number }>();
    h1Indices.forEach((startIdx, i) => {
      const nextStart =
        i + 1 < h1Indices.length ? h1Indices[i + 1] : preview.blocks.length;
      ranges.set(startIdx, { start: startIdx, end: nextStart });
    });

    return {
      tocItems: toc,
      sectionPathByBlock: paths,
      chapterRanges: ranges,
      stats: {
        totalBlocks: preview.blocks.length,
        formulaCount,
        tableCount,
        imageCount,
      },
    };
  }, [preview.blocks]);

  // Search matches
  const matchedBlockIndices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const indices: number[] = [];
    preview.blocks.forEach((b, idx) => {
      if (getBlockSearchableText(b).toLowerCase().includes(q)) {
        indices.push(idx);
      }
    });
    return indices;
  }, [preview.blocks, searchQuery]);

  useEffect(() => {
    setActiveMatchPos(0);
  }, [searchQuery]);

  const scrollToBlock = (blockIndex: number) => {
    const el = blockRefs.current.get(blockIndex);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleStepMatch = (delta: number) => {
    if (matchedBlockIndices.length === 0) return;
    const nextPos =
      (activeMatchPos + delta + matchedBlockIndices.length) % matchedBlockIndices.length;
    setActiveMatchPos(nextPos);
    scrollToBlock(matchedBlockIndices[nextPos]);
  };

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
    }, 1800);
  };

  const handleCopyFullMarkdown = () => {
    const md = serializeWordPreviewBlocksToMarkdown(preview.blocks, {
      includeBlockNumbers: showBlockNumbers,
    });
    void copyToClipboard(md, 'full-md');
  };

  const handleCopyChapter = (h1BlockIdx: number) => {
    const range = chapterRanges.get(h1BlockIdx);
    if (!range) return;
    const slice = preview.blocks.slice(range.start, range.end);
    const md = serializeWordPreviewBlocksToMarkdown(slice, {
      includeBlockNumbers: showBlockNumbers,
      startIndex: range.start + 1,
    });
    void copyToClipboard(md, `chapter-${h1BlockIdx}`);
  };

  const activeMatchBlockIndex =
    matchedBlockIndices.length > 0 ? matchedBlockIndices[activeMatchPos] : -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4 backdrop-blur-xs"
      onClick={() => !exporting && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="frame-word-preview-title"
    >
      <div
        className="flex h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-2xl dark:border-slate-800 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={onBack}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回調整</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <FileText className="h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
                <h3
                  id="frame-word-preview-title"
                  className="truncate text-sm font-bold text-slate-950 dark:text-white"
                >
                  Word 匯出完整解答預覽
                </h3>
                <span className="hidden rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 md:inline dark:bg-slate-800 dark:text-slate-300">
                  {preview.fileName}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Search box */}
            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-950">
              <Search className="h-3.5 w-3.5 text-slate-400" />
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
                placeholder="搜尋公式、節點、文字…"
                className="w-36 bg-transparent px-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 sm:w-44 dark:text-slate-100"
              />
              {searchQuery.trim() && (
                <div className="flex items-center gap-0.5 text-[10px] text-slate-500">
                  <span className="font-mono">
                    {matchedBlockIndices.length > 0
                      ? `${activeMatchPos + 1}/${matchedBlockIndices.length}`
                      : '0'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepMatch(-1)}
                    disabled={matchedBlockIndices.length === 0}
                    className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                    title="上一筆"
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepMatch(1)}
                    disabled={matchedBlockIndices.length === 0}
                    className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                    title="下一筆"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Toggle TOC */}
            <button
              type="button"
              onClick={() => setShowToc((v) => !v)}
              title="顯示或隱藏左側章節目錄"
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                showToc
                  ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">目錄</span>
            </button>

            {/* Toggle block numbers */}
            <button
              type="button"
              onClick={() => setShowBlockNumbers((v) => !v)}
              title="顯示區塊編號（#01、#02…），方便在 Google AI Studio 精確指出修改位置"
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                showBlockNumbers
                  ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Hash className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">區塊編號</span>
            </button>

            {/* Copy full Markdown */}
            <button
              type="button"
              onClick={handleCopyFullMarkdown}
              title="複製完整 Word 匯出內容（Markdown 格式含區塊編號），可直接貼到 Google AI Studio 指出修改處"
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-600"
            >
              {copiedKey === 'full-md' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700 dark:text-emerald-400">已複製全文</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>複製全文</span>
                </>
              )}
            </button>

            {/* Download Word */}
            <button
              type="button"
              disabled={exporting || exportingPdf}
              onClick={onDownload}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>下載中…</span>
                </>
              ) : (
                <>
                  <FileDown className="h-3.5 w-3.5" />
                  <span>下載 Word (.docx)</span>
                </>
              )}
            </button>

            {/* Download PDF */}
            {onDownloadPdf && (
              <button
                type="button"
                disabled={exporting || exportingPdf}
                onClick={onDownloadPdf}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-500 cursor-pointer"
              >
                {exportingPdf ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>產生 PDF…</span>
                  </>
                ) : (
                  <>
                    <FileText className="h-3.5 w-3.5" />
                    <span>下載 PDF (.pdf)</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={exporting || exportingPdf}
              onClick={onClose}
              aria-label="關閉預覽視窗"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Helper Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-blue-50/70 px-4 py-1.5 text-[11px] text-blue-900 dark:border-slate-800 dark:bg-sky-950/30 dark:text-sky-200">
          <span>
            此預覽與實際下載的 Word (.docx) 內容及附圖 100% 同步；滑鼠移至任意段落、公式、表格或附圖上，可點「複製定位」直接貼到 Google AI Studio 精確指定修改位置。
          </span>
          <div className="flex items-center gap-3 font-mono text-[10px] text-blue-800/80 dark:text-sky-300/80">
            <span>共 {stats.totalBlocks} 區塊</span>
            <span>公式 {stats.formulaCount}</span>
            <span className="inline-flex items-center gap-0.5">
              <Table2 className="h-3 w-3" />
              表格 {stats.tableCount}
            </span>
            <span className="inline-flex items-center gap-0.5">
              <ImageIcon className="h-3 w-3" />
              附圖 {stats.imageCount}
            </span>
          </div>
        </div>

        {/* Main Split Area: TOC + A4 Document Canvas */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left TOC Sidebar */}
          {showToc && (
            <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-3 py-2 text-[11px] font-bold tracking-wide text-slate-600 dark:border-slate-800 dark:text-slate-400">
                章節目錄（{tocItems.length}）
              </div>
              <nav className="flex-1 space-y-0.5 overflow-y-auto p-2 text-xs">
                {tocItems.map((item) => {
                  const isActive = activeTocIndex === item.blockIndex;
                  return (
                    <button
                      key={item.blockIndex}
                      type="button"
                      onClick={() => {
                        setActiveTocIndex(item.blockIndex);
                        scrollToBlock(item.blockIndex);
                      }}
                      className={`block w-full truncate rounded-md px-2 py-1.5 text-left transition-colors ${
                        item.level === 1
                          ? 'font-bold text-slate-800 dark:text-slate-100'
                          : 'pl-5 text-[11px] font-normal text-slate-600 dark:text-slate-400'
                      } ${
                        isActive
                          ? 'bg-blue-50 text-blue-700 dark:bg-sky-950/60 dark:text-sky-300'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title={item.text}
                    >
                      {showBlockNumbers && (
                        <span className="mr-1.5 font-mono text-[10px] text-slate-400">
                          #{String(item.blockIndex + 1).padStart(2, '0')}
                        </span>
                      )}
                      {item.text}
                    </button>
                  );
                })}
              </nav>
            </aside>
          )}

          {/* Right Scrollable A4 Document Preview */}
          <div className="flex-1 overflow-y-auto bg-slate-200/80 p-3 sm:p-6 dark:bg-slate-950">
            <article
              className="mx-auto max-w-[860px] rounded-md border border-slate-300/80 bg-white px-5 py-7 text-slate-900 shadow-lg sm:px-10 sm:py-10"
              style={{ fontFamily: '"Microsoft JhengHei", "PingFang TC", sans-serif' }}
            >
              {preview.blocks.map((block, idx) => {
                const blockNum = idx + 1;
                const blockTag = `#${String(blockNum).padStart(2, '0')}`;
                const sectionPath = sectionPathByBlock[idx] ?? '';
                const isSearchMatch =
                  searchQuery.trim().length > 0 && matchedBlockIndices.includes(idx);
                const isActiveMatch = idx === activeMatchBlockIndex;
                const copyBtnKey = `block-${idx}`;
                const chapterCopyKey = `chapter-${idx}`;

                return (
                  <div
                    key={idx}
                    ref={(el) => {
                      if (el) blockRefs.current.set(idx, el);
                      else blockRefs.current.delete(idx);
                    }}
                    className={`group relative rounded transition-colors ${
                      isActiveMatch
                        ? 'ring-2 ring-amber-400 bg-amber-50/40'
                        : isSearchMatch
                          ? 'bg-amber-50/25'
                          : 'hover:bg-slate-50/80'
                    }`}
                  >
                    {/* Page break visual divider for H1 with pageBreakBefore */}
                    {block.kind === 'h1' && block.pageBreakBefore && (
                      <div className="my-5 flex items-center gap-2 text-[10px] font-semibold tracking-wider text-slate-400 select-none">
                        <div className="h-px flex-1 border-t border-dashed border-slate-300" />
                        <span>Word 分頁符號（新頁開始）</span>
                        <div className="h-px flex-1 border-t border-dashed border-slate-300" />
                      </div>
                    )}

                    {/* Floating Block Number & Copy Reference Action */}
                    <div className="flex items-start gap-2">
                      {showBlockNumbers && (
                        <span
                          className="mt-1 w-8 shrink-0 select-none text-right font-mono text-[10px] text-slate-400"
                          title={`區塊 ${blockTag}（${BLOCK_KIND_LABELS[block.kind]}）`}
                        >
                          {blockTag}
                        </span>
                      )}

                      <div className="min-w-0 flex-1 pr-2">
                        {block.kind === 'title' && (
                          <h1 className="mt-1 mb-2 text-center text-xl font-bold text-slate-900">
                            {highlightText(block.text, searchQuery)}
                          </h1>
                        )}

                        {block.kind === 'subtitle' && (
                          <p className="mb-5 text-center text-xs text-slate-500">
                            {highlightText(block.text, searchQuery)}
                          </p>
                        )}

                        {block.kind === 'h1' && (
                          <h2 className="mt-5 mb-2.5 border-b-2 border-blue-700 pb-1 text-base font-bold text-blue-950">
                            {highlightText(block.text, searchQuery)}
                          </h2>
                        )}

                        {block.kind === 'h2' && (
                          <h3 className="mt-4 mb-1.5 text-sm font-bold text-blue-700">
                            {highlightText(block.text, searchQuery)}
                          </h3>
                        )}

                        {block.kind === 'body' && (
                          <p
                            className={`my-1 text-[13px] leading-relaxed ${
                              block.bold ? 'font-bold' : ''
                            }`}
                            style={{
                              color: block.color ? `#${block.color}` : '#1E293B',
                              paddingLeft: block.indent
                                ? `${Math.round(block.indent / 16)}px`
                                : undefined,
                            }}
                          >
                            {highlightText(block.text, searchQuery)}
                          </p>
                        )}

                        {block.kind === 'formula' && (
                          <div className="my-1.5 ml-3 border-l-[3px] border-blue-500 bg-slate-50 px-3 py-1.5 text-xs">
                            {block.label && (
                              <span className="font-bold text-blue-950">
                                {highlightText(`${block.label}：`, searchQuery)}
                              </span>
                            )}
                            <span
                              className="break-words text-slate-900"
                              style={{ fontFamily: 'Consolas, "Courier New", monospace' }}
                            >
                              {highlightText(block.text, searchQuery)}
                            </span>
                          </div>
                        )}

                        {block.kind === 'warning' && (
                          <div className="my-2 flex items-start gap-2 border-l-4 border-amber-600 bg-amber-50 px-3 py-2 text-[13px] font-bold text-amber-800">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                            <span>{highlightText(block.text, searchQuery)}</span>
                          </div>
                        )}

                        {block.kind === 'callout' && (
                          <div className="my-2 flex items-start gap-2 border-l-4 border-violet-600 bg-violet-50 px-3 py-2 text-[13px] text-violet-950">
                            <Info className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" />
                            <span>{highlightText(block.text, searchQuery)}</span>
                          </div>
                        )}

                        {block.kind === 'table' && (
                          <div className="my-2.5 overflow-x-auto">
                            <table className="w-full border-collapse border border-slate-300">
                              <thead>
                                <tr className="bg-blue-950 text-white">
                                  {block.headers.map((h, hIdx) => (
                                    <th
                                      key={hIdx}
                                      className={`border border-slate-300 text-center font-bold ${
                                        block.compact
                                          ? 'px-1.5 py-1 text-[11px]'
                                          : 'px-2 py-1.5 text-xs'
                                      }`}
                                    >
                                      {highlightText(h, searchQuery)}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {block.rows.map((row, rIdx) => {
                                  const isLast =
                                    block.highlightLastRow && rIdx === block.rows.length - 1;
                                  return (
                                    <tr
                                      key={rIdx}
                                      className={
                                        isLast
                                          ? 'bg-blue-50 font-bold text-blue-950'
                                          : rIdx % 2 === 1
                                            ? 'bg-slate-50 text-slate-900'
                                            : 'bg-white text-slate-900'
                                      }
                                    >
                                      {row.map((cell, cIdx) => (
                                        <td
                                          key={cIdx}
                                          className={`border border-slate-300 ${
                                            cIdx === 0 ? 'text-left' : 'text-right'
                                          } ${
                                            block.compact
                                              ? 'px-1.5 py-1 text-[11px]'
                                              : 'px-2 py-1 text-xs'
                                          }`}
                                        >
                                          {highlightText(cell, searchQuery)}
                                        </td>
                                      ))}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {block.kind === 'image' && (
                          <div className="my-3 flex flex-col items-center">
                            {imageUrlMap.get(idx) ? (
                              <img
                                src={imageUrlMap.get(idx)}
                                alt={block.title ?? '結構分析附圖'}
                                width={block.width}
                                height={block.height}
                                className="max-w-full rounded border border-slate-200 bg-white shadow-xs"
                              />
                            ) : (
                              <div className="rounded border border-dashed border-slate-300 px-6 py-4 text-xs text-slate-400">
                                附圖載入失敗
                              </div>
                            )}
                            <span className="mt-1 text-[10px] text-slate-400">
                              Word 嵌入尺寸：{block.width} × {block.height} px
                            </span>
                          </div>
                        )}

                        {block.kind === 'footer' && (
                          <p className="mt-6 text-right text-[11px] text-slate-500">
                            {highlightText(block.text, searchQuery)}
                          </p>
                        )}
                      </div>

                      {/* Hover Quick Actions */}
                      <div className="mt-0.5 flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        {block.kind === 'h1' && (
                          <button
                            type="button"
                            onClick={() => handleCopyChapter(idx)}
                            title="複製這一整個章節（Markdown 含區塊編號）"
                            className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            {copiedKey === chapterCopyKey ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                <span>已複製本章</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>複製本章</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void copyToClipboard(
                              buildBlockReferenceText(block, blockNum, sectionPath),
                              copyBtnKey
                            )
                          }
                          title="複製此區塊的章節路徑與編號，方便在 Google AI Studio 精確指出修改位置"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 shadow-2xs hover:border-blue-300 hover:text-blue-700"
                        >
                          {copiedKey === copyBtnKey ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span className="text-emerald-700">已複製定位</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>複製定位</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </article>
          </div>
        </div>
      </div>
    </div>
  );
};
