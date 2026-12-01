import { jsPDF } from 'jspdf';
import { APP_VERSION } from '../config/version';
import { PERIOD_METHOD_LABELS } from '../engine/spectrumEngine';
import type { SpectrumResult } from '../types/spectrum';
import {
  deriveFuFormula,
  deriveSaFormula,
  describeRatioModification,
} from './calculationBook';

export interface PdfChartImage {
  dataUrl: string;
  width: number;
  height: number;
}

type CellAlign = 'left' | 'center' | 'right';

interface TableOptions {
  colWidths: number[];
  alignments?: CellAlign[];
  highlightRowIndex?: number;
  compact?: boolean;
  monoCols?: number[];
}

const SANS_FONT =
  '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", "Source Han Sans TC", -apple-system, BlinkMacSystemFont, sans-serif';
const MONO_FONT =
  '"JetBrains Mono", "SFMono-Regular", Menlo, Consolas, "Noto Sans TC", monospace';

const COLORS = {
  navy: '#1E3A8A',
  blue: '#1D4ED8',
  blueBg: '#EFF6FF',
  blueBorder: '#BFDBFE',
  ink: '#0F172A',
  body: '#334155',
  muted: '#64748B',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  headerBg: '#F1F5F9',
  zebraBg: '#F8FAFC',
  amberText: '#92400E',
  amberBg: '#FFFBEB',
  amberBorder: '#FCD34D',
  rose: '#BE123C',
  emerald: '#047857',
  violet: '#6D28D9',
  white: '#FFFFFF',
};

const PAGE_W = 794; // A4 logical width (96 DPI equivalent)
const PAGE_H = 1123; // A4 logical height
const SCALE = 2; // 2x Retina -> 1588 x 2246 px (~192 DPI)
const MARGIN_X = 44;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 50;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const MAX_Y = PAGE_H - MARGIN_BOTTOM;

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

class A4PdfComposer {
  private pages: HTMLCanvasElement[] = [];
  private ctx!: CanvasRenderingContext2D;
  private y = MARGIN_TOP;
  private readonly docTitle: string;
  private readonly dateStr: string;
  private readonly appVersion: string;

  constructor(docTitle: string, dateStr: string, appVersion: string = APP_VERSION) {
    this.docTitle = docTitle;
    this.dateStr = dateStr;
    this.appVersion = appVersion;
    this.newPage();
  }

  private newPage(): void {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W * SCALE;
    canvas.height = PAGE_H * SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('無法建立 PDF 繪圖畫布');
    }
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = COLORS.white;
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.textBaseline = 'top';
    this.pages.push(canvas);
    this.ctx = ctx;
    this.y = this.pages.length === 1 ? 30 : MARGIN_TOP;
  }

  public ensureSpace(needed: number): void {
    if (this.y + needed > MAX_Y) {
      this.newPage();
    }
  }

  public addGap(px: number): void {
    this.y += px;
  }

  private setFont(size: number, weight: '400' | '500' | '600' | '700' = '400', mono = false): void {
    this.ctx.font = `${weight} ${size}px ${mono ? MONO_FONT : SANS_FONT}`;
  }

  private wrapText(text: string, maxWidth: number): string[] {
    const rawLines = String(text ?? '').split('\n');
    const result: string[] = [];

    for (const raw of rawLines) {
      if (!raw) {
        result.push('');
        continue;
      }
      let current = '';
      for (const ch of raw) {
        const test = current + ch;
        if (this.ctx.measureText(test).width > maxWidth && current.length > 0) {
          result.push(current);
          current = ch;
        } else {
          current = test;
        }
      }
      if (current) result.push(current);
    }

    return result.length > 0 ? result : [''];
  }

  public drawCoverHeader(
    title: string,
    subtitle: string,
    metaItems: Array<{ label: string; value: string }>
  ): void {
    const ctx = this.ctx;
    // Top deep navy formal engineering bar
    ctx.fillStyle = COLORS.navy;
    ctx.fillRect(MARGIN_X, this.y, CONTENT_W, 5);
    this.y += 14;

    // Report classification eyebrow
    this.setFont(9.5, '600');
    ctx.fillStyle = COLORS.blue;
    ctx.fillText('建築物耐震設計規範及解說（內政部營建署）· 結構耐震分析計算書', MARGIN_X, this.y);

    // Date on right
    this.setFont(9.5, '400', true);
    ctx.fillStyle = COLORS.muted;
    const dateLabel = `製作日期：${this.dateStr} ｜ ${this.appVersion}`;
    const dw = ctx.measureText(dateLabel).width;
    ctx.fillText(dateLabel, MARGIN_X + CONTENT_W - dw, this.y);
    this.y += 19;

    // Main title
    this.setFont(19, '700');
    ctx.fillStyle = COLORS.ink;
    const titleLines = this.wrapText(title, CONTENT_W);
    for (const line of titleLines) {
      ctx.fillText(line, MARGIN_X, this.y);
      this.y += 25;
    }

    // Subtitle
    this.setFont(10.5, '400');
    ctx.fillStyle = COLORS.body;
    const subLines = this.wrapText(subtitle, CONTENT_W);
    for (const line of subLines) {
      ctx.fillText(line, MARGIN_X, this.y);
      this.y += 15;
    }
    this.y += 6;

    // Metadata strip box
    const boxH = 38;
    ctx.fillStyle = COLORS.zebraBg;
    ctx.strokeStyle = COLORS.borderLight;
    ctx.lineWidth = 1;
    ctx.fillRect(MARGIN_X, this.y, CONTENT_W, boxH);
    ctx.strokeRect(MARGIN_X, this.y, CONTENT_W, boxH);

    const colW = CONTENT_W / metaItems.length;
    metaItems.forEach((item, idx) => {
      const cx = MARGIN_X + idx * colW;
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(cx, this.y + 6);
        ctx.lineTo(cx, this.y + boxH - 6);
        ctx.strokeStyle = COLORS.borderLight;
        ctx.stroke();
      }
      this.setFont(8.5, '500');
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(item.label, cx + 10, this.y + 6);

      this.setFont(10, '700');
      ctx.fillStyle = COLORS.ink;
      const clipped = this.wrapText(item.value, colW - 18)[0] || '';
      ctx.fillText(clipped, cx + 10, this.y + 20);
    });

    this.y += boxH + 12;
  }

  public drawKpiStrip(
    kpis: Array<{ label: string; value: string; sub: string; accent: string }>
  ): void {
    const h = 58;
    this.ensureSpace(h + 10);
    const gap = 8;
    const cardW = (CONTENT_W - gap * (kpis.length - 1)) / kpis.length;
    const ctx = this.ctx;

    kpis.forEach((kpi, idx) => {
      const x = MARGIN_X + idx * (cardW + gap);
      ctx.fillStyle = COLORS.white;
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = 1;
      ctx.fillRect(x, this.y, cardW, h);
      ctx.strokeRect(x, this.y, cardW, h);

      // Top accent line
      ctx.fillStyle = kpi.accent;
      ctx.fillRect(x, this.y, cardW, 3);

      this.setFont(8.5, '500');
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(kpi.label, x + 9, this.y + 9);

      this.setFont(13.5, '700', true);
      ctx.fillStyle = kpi.accent;
      ctx.fillText(kpi.value, x + 9, this.y + 23);

      this.setFont(8.5, '400', true);
      ctx.fillStyle = COLORS.body;
      const subClipped = this.wrapText(kpi.sub, cardW - 16)[0] || '';
      ctx.fillText(subClipped, x + 9, this.y + 42);
    });

    this.y += h + 14;
  }

  public drawSectionHeading(title: string): void {
    // Keep heading with at least 64px of content below it
    this.ensureSpace(88);
    const ctx = this.ctx;

    ctx.fillStyle = COLORS.navy;
    ctx.fillRect(MARGIN_X, this.y + 1, 4, 15);

    this.setFont(12.5, '700');
    ctx.fillStyle = COLORS.navy;
    ctx.fillText(title, MARGIN_X + 11, this.y);
    this.y += 20;

    ctx.beginPath();
    ctx.moveTo(MARGIN_X, this.y);
    ctx.lineTo(MARGIN_X + CONTENT_W, this.y);
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    this.y += 8;
  }

  public drawParagraph(
    text: string,
    opts?: { size?: number; color?: string; bold?: boolean; mono?: boolean; indent?: number }
  ): void {
    const size = opts?.size ?? 9.5;
    const indent = opts?.indent ?? 0;
    const lineH = size * 1.5;
    this.setFont(size, opts?.bold ? '700' : '400', opts?.mono ?? false);
    const lines = this.wrapText(text, CONTENT_W - indent);
    this.ensureSpace(lines.length * lineH + 4);
    this.ctx.fillStyle = opts?.color ?? COLORS.body;

    for (const line of lines) {
      if (this.y + lineH > MAX_Y) {
        this.newPage();
        this.setFont(size, opts?.bold ? '700' : '400', opts?.mono ?? false);
        this.ctx.fillStyle = opts?.color ?? COLORS.body;
      }
      this.ctx.fillText(line, MARGIN_X + indent, this.y);
      this.y += lineH;
    }
    this.y += 4;
  }

  public drawCalloutBox(
    heading: string,
    lines: string[],
    variant: 'blue' | 'amber' | 'slate' = 'slate',
    monoBody = true
  ): void {
    const palette =
      variant === 'blue'
        ? { bg: COLORS.blueBg, border: COLORS.blueBorder, accent: COLORS.blue, head: COLORS.navy }
        : variant === 'amber'
          ? { bg: COLORS.amberBg, border: COLORS.amberBorder, accent: '#D97706', head: COLORS.amberText }
          : { bg: COLORS.zebraBg, border: COLORS.borderLight, accent: COLORS.muted, head: COLORS.ink };

    const padX = 12;
    const padY = 9;
    const innerW = CONTENT_W - padX * 2 - 4;
    const lineH = 14;

    this.setFont(9, '400', monoBody);
    const wrappedLines: string[] = [];
    for (const raw of lines) {
      wrappedLines.push(...this.wrapText(raw, innerW));
    }

    const totalH = padY * 2 + (heading ? 16 : 0) + wrappedLines.length * lineH;
    this.ensureSpace(totalH + 6);

    const ctx = this.ctx;
    ctx.fillStyle = palette.bg;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.fillRect(MARGIN_X, this.y, CONTENT_W, totalH);
    ctx.strokeRect(MARGIN_X, this.y, CONTENT_W, totalH);

    // Left accent strip
    ctx.fillStyle = palette.accent;
    ctx.fillRect(MARGIN_X, this.y, 3.5, totalH);

    let cy = this.y + padY;
    if (heading) {
      this.setFont(9.5, '700');
      ctx.fillStyle = palette.head;
      ctx.fillText(heading, MARGIN_X + padX + 2, cy);
      cy += 16;
    }

    this.setFont(9, '400', monoBody);
    ctx.fillStyle = variant === 'amber' ? COLORS.amberText : COLORS.ink;
    for (const wl of wrappedLines) {
      ctx.fillText(wl, MARGIN_X + padX + 2, cy);
      cy += lineH;
    }

    this.y += totalH + 8;
  }

  public drawTable(headers: string[], rows: string[][], options: TableOptions): void {
    const { colWidths, alignments, highlightRowIndex, compact = false, monoCols = [] } = options;
    const totalW = colWidths.reduce((a, b) => a + b, 0);
    const scaleRatio = CONTENT_W / totalW;
    const widths = colWidths.map((w) => w * scaleRatio);

    const fontSize = compact ? 8.3 : 9;
    const lineH = compact ? 12 : 13.5;
    const padX = compact ? 5.5 : 8;
    const padY = compact ? 4.5 : 6;
    const headerH = compact ? 22 : 25;

    const drawHeaderRow = () => {
      const ctx = this.ctx;
      ctx.fillStyle = COLORS.headerBg;
      ctx.fillRect(MARGIN_X, this.y, CONTENT_W, headerH);
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(MARGIN_X, this.y, CONTENT_W, headerH);

      // Top dark rule for crisp engineering table feel
      ctx.fillStyle = COLORS.navy;
      ctx.fillRect(MARGIN_X, this.y, CONTENT_W, 1.5);

      let x = MARGIN_X;
      this.setFont(fontSize, '700');
      ctx.fillStyle = COLORS.ink;

      headers.forEach((h, cIdx) => {
        const w = widths[cIdx];
        if (cIdx > 0) {
          ctx.beginPath();
          ctx.moveTo(x, this.y);
          ctx.lineTo(x, this.y + headerH);
          ctx.strokeStyle = COLORS.borderLight;
          ctx.stroke();
        }
        const align = alignments?.[cIdx] ?? 'left';
        const tw = ctx.measureText(h).width;
        const tx =
          align === 'right'
            ? x + w - padX - tw
            : align === 'center'
              ? x + (w - tw) / 2
              : x + padX;
        ctx.fillText(h, tx, this.y + (headerH - fontSize) / 2);
        x += w;
      });

      this.y += headerH;
    };

    // Ensure at least header + first row fit on current page
    this.ensureSpace(headerH + 28);
    drawHeaderRow();

    rows.forEach((row, rIdx) => {
      const isHighlight = highlightRowIndex === rIdx;
      const cellLines: string[][] = row.map((cell, cIdx) => {
        const isMono = monoCols.includes(cIdx);
        this.setFont(fontSize, isHighlight ? '700' : '400', isMono);
        return this.wrapText(cell, Math.max(16, widths[cIdx] - padX * 2));
      });
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = maxLines * lineH + padY * 2;

      if (this.y + rowH > MAX_Y) {
        this.newPage();
        drawHeaderRow();
      }

      const ctx = this.ctx;
      ctx.fillStyle = isHighlight
        ? COLORS.blueBg
        : rIdx % 2 === 1
          ? COLORS.zebraBg
          : COLORS.white;
      ctx.fillRect(MARGIN_X, this.y, CONTENT_W, rowH);

      ctx.strokeStyle = COLORS.borderLight;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(MARGIN_X, this.y, CONTENT_W, rowH);

      let x = MARGIN_X;
      cellLines.forEach((lines, cIdx) => {
        const w = widths[cIdx];
        const isMono = monoCols.includes(cIdx);
        if (cIdx > 0) {
          ctx.beginPath();
          ctx.moveTo(x, this.y);
          ctx.lineTo(x, this.y + rowH);
          ctx.strokeStyle = COLORS.borderLight;
          ctx.stroke();
        }
        this.setFont(fontSize, isHighlight ? '700' : '400', isMono);
        ctx.fillStyle = isHighlight ? COLORS.navy : COLORS.ink;
        const align = alignments?.[cIdx] ?? 'left';

        lines.forEach((line, lIdx) => {
          const tw = ctx.measureText(line).width;
          const tx =
            align === 'right'
              ? x + w - padX - tw
              : align === 'center'
                ? x + (w - tw) / 2
                : x + padX;
          ctx.fillText(line, tx, this.y + padY + lIdx * lineH);
        });
        x += w;
      });

      this.y += rowH;
    });

    this.y += 10;
  }

  public async drawChartImage(chart: PdfChartImage | null, caption: string, maxH = 340): Promise<void> {
    if (!chart) return;
    const img = await loadImage(chart.dataUrl);
    if (!img) return;

    const aspect = (chart.height || img.naturalHeight || 430) / (chart.width || img.naturalWidth || 880);
    let drawW = CONTENT_W - 12;
    let drawH = drawW * aspect;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH / aspect;
    }

    const totalNeeded = drawH + 34;
    this.ensureSpace(totalNeeded);

    const ctx = this.ctx;
    const boxX = MARGIN_X;
    const boxY = this.y;
    const boxH = drawH + 12;

    ctx.fillStyle = COLORS.white;
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.fillRect(boxX, boxY, CONTENT_W, boxH);
    ctx.strokeRect(boxX, boxY, CONTENT_W, boxH);

    const imgX = MARGIN_X + (CONTENT_W - drawW) / 2;
    ctx.drawImage(img, imgX, boxY + 6, drawW, drawH);

    this.y = boxY + boxH + 6;
    this.setFont(8.8, '500');
    ctx.fillStyle = COLORS.muted;
    const cw = ctx.measureText(caption).width;
    ctx.fillText(caption, MARGIN_X + (CONTENT_W - cw) / 2, this.y);
    this.y += 18;
  }

  public drawSignatureBlock(): void {
    const blockH = 74;
    this.ensureSpace(blockH + 12);

    const ctx = this.ctx;
    const cols = ['結構計算', '設計覆核', '結構技師簽章', '簽核日期'];
    const colW = CONTENT_W / cols.length;

    ctx.fillStyle = COLORS.headerBg;
    ctx.fillRect(MARGIN_X, this.y, CONTENT_W, 22);
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(MARGIN_X, this.y, CONTENT_W, blockH);

    cols.forEach((label, idx) => {
      const x = MARGIN_X + idx * colW;
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(x, this.y);
        ctx.lineTo(x, this.y + blockH);
        ctx.strokeStyle = COLORS.border;
        ctx.stroke();
      }
      this.setFont(9, '700');
      ctx.fillStyle = COLORS.ink;
      const tw = ctx.measureText(label).width;
      ctx.fillText(label, x + (colW - tw) / 2, this.y + 6);
    });

    ctx.beginPath();
    ctx.moveTo(MARGIN_X, this.y + 22);
    ctx.lineTo(MARGIN_X + CONTENT_W, this.y + 22);
    ctx.strokeStyle = COLORS.border;
    ctx.stroke();

    this.y += blockH + 10;
  }

  public save(filename: string): void {
    const totalPages = this.pages.length;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    this.pages.forEach((canvas, idx) => {
      const pageNum = idx + 1;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        // Page 2+ running header
        if (pageNum > 1) {
          ctx.font = `600 8.5px ${SANS_FONT}`;
          ctx.fillStyle = COLORS.muted;
          ctx.textBaseline = 'top';
          ctx.fillText(this.docTitle, MARGIN_X, 22);

          const rightHeader = '台灣建築物耐震設計反應譜與地震力計算書';
          const rw = ctx.measureText(rightHeader).width;
          ctx.fillText(rightHeader, MARGIN_X + CONTENT_W - rw, 22);

          ctx.beginPath();
          ctx.moveTo(MARGIN_X, 38);
          ctx.lineTo(MARGIN_X + CONTENT_W, 38);
          ctx.strokeStyle = COLORS.borderLight;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }

        // Running footer on every page
        const footerRuleY = PAGE_H - 36;
        ctx.beginPath();
        ctx.moveTo(MARGIN_X, footerRuleY);
        ctx.lineTo(MARGIN_X + CONTENT_W, footerRuleY);
        ctx.strokeStyle = COLORS.borderLight;
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.font = `400 8.2px ${SANS_FONT}`;
        ctx.fillStyle = COLORS.muted;
        ctx.textBaseline = 'top';
        ctx.fillText(
          `依內政部《建築物耐震設計規範及解說》核算 · 台灣耐震設計反應譜及地震力計算系統 ${this.appVersion}`,
          MARGIN_X,
          footerRuleY + 8
        );

        ctx.font = `600 8.5px ${MONO_FONT}`;
        const pageStr = `第 ${pageNum} 頁 / 共 ${totalPages} 頁`;
        const pw = ctx.measureText(pageStr).width;
        ctx.fillText(pageStr, MARGIN_X + CONTENT_W - pw, footerRuleY + 8);
        ctx.restore();
      }

      if (idx > 0) {
        doc.addPage('a4', 'portrait');
      }
      const imgData = canvas.toDataURL('image/jpeg', 0.93);
      doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    });

    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

export async function exportPdfCalculationBook(
  projectName: string,
  res: SpectrumResult,
  spectrumChart: PdfChartImage | null,
  storyChart: PdfChartImage | null,
  appVersion: string = APP_VERSION
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout/errors and fall back to system CJK fonts
    }
  }
  const title = projectName || `${res.locationLabel} 耐震設計計算書`;
  const todayStr = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const composer = new A4PdfComposer(title, todayStr, appVersion);
  const sadDer = deriveSaFormula('DBE', res);
  const samDer = deriveSaFormula('MCE', res);
  const fuDbeDer = deriveFuFormula('DBE', res);
  const fuMceDer = deriveFuFormula('MCE', res);
  const vd = res.verticalDistribution;
  const bf = res.basementForce;
  const df = res.driftForce;
  const vf = res.verticalForce;
  const vStarDivisor = res.isTaipei ? '3.5' : '4.2';

  // Cover Header + Executive KPI Summary
  composer.drawCoverHeader(
    title,
    `工址：${res.locationLabel}　｜　地盤：${res.isTaipei ? res.taipeiZoneLabel : res.soilLabel}　｜　結構系統：${res.structuralSystemLabel}`,
    [
      { label: '工址地區', value: res.locationLabel },
      { label: '地盤 / 分區', value: res.isTaipei ? (res.taipeiZoneLabel ?? '臺北盆地') : res.soilLabel },
      { label: '用途分類', value: `${res.buildingClass} (I=${res.importanceFactor.toFixed(2)})` },
      { label: '總樓層 / 高度', value: `${vd.storyCount}F / ${res.buildingHeight.toFixed(1)}m` },
    ]
  );

  composer.drawKpiStrip([
    {
      label: '工址設計譜加速度',
      value: `SDS ${res.Sds.toFixed(3)}g`,
      sub: `SD1 ${res.Sd1.toFixed(3)}g · Z=${(0.4 * res.Sds).toFixed(3)}g`,
      accent: COLORS.blue,
    },
    {
      label: '採用基本振動週期',
      value: `T = ${res.usedPeriod.toFixed(3)} s`,
      sub: `SaD ${res.saDStruct.toFixed(3)}g · SaM ${res.saMStruct.toFixed(3)}g`,
      accent: COLORS.navy,
    },
    {
      label: '控制設計地震力 Vd',
      value: `${res.Vd.toFixed(2)} tf`,
      sub: `C = ${(res.Vd / Math.max(1e-9, res.weight)).toFixed(4)} (${res.controllingKey === 'V_star' ? 'V*' : res.controllingKey})`,
      accent: COLORS.rose,
    },
    {
      label: '基底傾倒力矩 M0',
      value: `${vd.baseOverturningMoment.toFixed(1)} tf·m`,
      sub: `τ=${vd.baseTau.toFixed(2)} · Heff=${vd.effectiveForceHeight.toFixed(1)}m`,
      accent: COLORS.emerald,
    },
  ]);

  // 一、工程基本資料與輸入參數
  composer.drawSectionHeading('一、工程基本資料與輸入參數');
  composer.drawTable(
    ['參數項目', '輸入／採用值', '規範依據與備註'],
    [
      ['工址所在地點', res.locationLabel, res.isTaipei ? '臺北盆地微分區（表 2-6(c)）' : '一般震區／近斷層區域'],
      ['地盤分類', res.isTaipei ? `${res.taipeiZoneLabel}` : res.soilLabel, res.isTaipei ? '直接給定工址係數' : '表 2-2(a)~(d) 工址放大係數'],
      ['建築物用途分類與用途係數 I', `${res.buildingClass}（I = ${res.importanceFactor.toFixed(2)}）`, '規範第 2.8 節表 2-7'],
      ['建築物高度 hn 與樓層數 n', `${res.buildingHeight.toFixed(2)} m · 地上 ${vd.storyCount} 層`, vd.isCustomStories ? '自訂各層高與層重' : '均勻分配樓層'],
      ['建築物靜載重總重量 W', `${res.weight.toFixed(1)} tf`, '規範第 2.2 節（W = ΣWx）'],
      ['結構系統與韌性容量 R', `${res.structuralSystemLabel}（R = ${res.R.toFixed(2)}）`, res.heightLimit ? `高度上限 ${res.heightLimit} m${res.heightExceedsLimit ? '（已超限）' : ''}` : '無高度限制（表 1-3）'],
      ['起始降伏地震力放大倍數 αy', res.alphaY.toFixed(2), '規範第 2.2 節（極限鋼構 1.2 / RC 1.5 / 容許 1.0）'],
      ['有效阻尼比 ξ', `${res.dampingRatio.toFixed(1)}%`, `阻尼修正 Bs = ${res.bs.toFixed(2)}、B1 = ${res.b1.toFixed(2)}（表 3-1）`],
      ['週期計算方式', PERIOD_METHOD_LABELS[res.periodMethod], res.isCustomPeriod ? `自訂週期（上限 1.4T = ${res.maxAllowedPeriod.toFixed(3)} s）` : '採用經驗公式週期'],
    ],
    { colWidths: [28, 34, 38], monoCols: [1] }
  );

  // 二、工址震區係數與工址放大係數
  composer.drawSectionHeading('二、工址震區係數與工址放大係數');
  if (res.isTaipei) {
    composer.drawTable(
      ['參數符號', '設計地震 (DBE)', '最大考量地震 (MCE)', '說明'],
      [
        ['SDS / SMS', `${res.Sds.toFixed(3)} g`, `${res.Sms.toFixed(3)} g`, `${res.taipeiZoneLabel} 直接查表 2-6(c)`],
        ['T0D / T0M（5%阻尼）', `${res.T0.toFixed(3)} sec`, `${res.T0Mce.toFixed(3)} sec`, '短週期與中長週期轉換點'],
        ['SD1 / SM1（等效）', `${res.Sd1.toFixed(3)} g`, `${res.Sm1.toFixed(3)} g`, 'SD1 = SDS × T0D；SM1 = SMS × T0M'],
        ['等值地表加速度 Z / ZM', `${(0.4 * res.Sds).toFixed(4)} g`, `${(0.4 * res.Sms).toFixed(4)} g`, 'Z = 0.4 SDS；ZM = 0.4 SMS'],
      ],
      { colWidths: [28, 18, 18, 36], alignments: ['left', 'right', 'right', 'left'], monoCols: [1, 2] }
    );
  } else {
    composer.drawTable(
      ['係數項目', '設計地震 (DBE)', '最大考量地震 (MCE)', '規範依據與計算說明'],
      [
        ['震區短週期係數 SsD / SsM', res.ssD.toFixed(3), res.ssM.toFixed(3), res.nearFaultActive ? `基準 (${res.baseSsD.toFixed(3)}/${res.baseSsM.toFixed(3)}) 與斷層包絡` : '規範表 2-1'],
        ['震區一秒週期係數 S1D / S1M', res.s1D.toFixed(3), res.s1M.toFixed(3), res.nearFaultActive ? `基準 (${res.baseS1D.toFixed(3)}/${res.baseS1M.toFixed(3)}) 與斷層包絡` : '規範表 2-1'],
        ['短週期工址放大係數 Fa / FaM', res.faD?.toFixed(2) ?? '—', res.faM?.toFixed(2) ?? '—', `${res.soilLabel} 查表內插`],
        ['一秒週期工址放大係數 Fv / FvM', res.fvD?.toFixed(2) ?? '—', res.fvM?.toFixed(2) ?? '—', `${res.soilLabel} 查表內插`],
        ['工址短週期譜加速度 SDS / SMS', `${res.Sds.toFixed(3)} g`, `${res.Sms.toFixed(3)} g`, 'SDS = Fa × SsD；SMS = FaM × SsM'],
        ['工址一秒週期譜加速度 SD1 / SM1', `${res.Sd1.toFixed(3)} g`, `${res.Sm1.toFixed(3)} g`, 'SD1 = Fv × S1D；SM1 = FvM × S1M'],
        ['等值地表加速度 Z / ZM', `${(0.4 * res.Sds).toFixed(4)} g`, `${(0.4 * res.Sms).toFixed(4)} g`, 'Z = 0.4 SDS；ZM = 0.4 SMS'],
      ],
      { colWidths: [30, 17, 17, 36], alignments: ['left', 'right', 'right', 'left'], monoCols: [1, 2] }
    );

    if (res.nearFaultActive && res.faultDetails.length > 0) {
      composer.drawTable(
        ['鄰近斷層名稱', '距離 (km)', 'SDS (g)', 'SD1 (g)', 'SMS (g)', 'SM1 (g)'],
        res.faultDetails.map((f) => [
          f.name,
          f.distanceKm.toFixed(1),
          f.Sds.toFixed(3),
          f.Sd1.toFixed(3),
          f.Sms.toFixed(3),
          f.Sm1.toFixed(3),
        ]),
        {
          colWidths: [30, 14, 14, 14, 14, 14],
          alignments: ['left', 'right', 'right', 'right', 'right', 'right'],
          monoCols: [1, 2, 3, 4, 5],
          compact: true,
        }
      );
    }
  }

  // 三、阻尼比修正係數與轉換週期
  composer.drawSectionHeading('三、阻尼修正係數與轉換週期（表 3-1）');
  composer.drawTable(
    ['參數項目', 'DBE 設計地震', 'MCE 最大考量地震', '中小度地震 SaD*'],
    [
      ['阻尼修正係數 Bs / B1', `${res.bs.toFixed(2)} / ${res.b1.toFixed(2)}`, `${res.bs.toFixed(2)} / ${res.b1.toFixed(2)}`, `${res.bs.toFixed(2)} / ${res.b1.toFixed(2)}（÷${res.moderateDivisor}）`],
      ['阻尼修正平台值 SDS/Bs', `${res.SdsDamped.toFixed(4)} g`, `${res.SmsDamped.toFixed(4)} g`, `${res.SdsModerateDamped.toFixed(4)} g`],
      ['轉換週期 T0（含阻尼修正）', `${res.T0Damped.toFixed(3)} sec`, `${res.T0MceDamped.toFixed(3)} sec`, `${res.T0ModerateDamped.toFixed(3)} sec`],
      ['轉折點 0.2T0 / 2.5T0', `${res.tsD.toFixed(3)} / ${res.tlD.toFixed(3)} s`, `${res.tsM.toFixed(3)} / ${res.tlM.toFixed(3)} s`, `${res.tsModerate.toFixed(3)} / ${res.tlModerate.toFixed(3)} s`],
    ],
    { colWidths: [28, 24, 24, 24], alignments: ['left', 'right', 'right', 'right'], monoCols: [1, 2, 3] }
  );

  // 四、基本振動週期與 五、反應譜加速度推導
  composer.drawSectionHeading('四、基本振動週期與反應譜加速度推導');
  composer.drawCalloutBox(
    '4.1 建築物基本振動週期 T（規範第 2.6 節）',
    [
      `經驗公式週期 T_emp = ${res.empiricalPeriod.toFixed(3)} sec（${PERIOD_METHOD_LABELS[res.periodMethod]}，hn = ${res.buildingHeight.toFixed(2)} m）`,
      `動力分析週期上限 1.4 × T_emp = ${res.maxAllowedPeriod.toFixed(3)} sec`,
      `本案採用週期 T = ${res.usedPeriod.toFixed(3)} sec（${res.isCustomPeriod ? '自訂輸入週期' : '採用經驗公式週期'}${res.customPeriodExceedsLimit ? ' · 已達 1.4T 上限' : ''}）`,
    ],
    'slate'
  );

  composer.drawCalloutBox(
    '4.2 結構週期處譜加速度推導（DBE / MCE / 中小度地震）',
    [
      `[DBE]  落點區間：${sadDer.zoneLabel}`,
      `       公式：${sadDer.formulaExpr}`,
      ...sadDer.steps.map((s) => `       ${s}`),
      `       結果：${sadDer.resultLine}`,
      `[MCE]  落點區間：${samDer.zoneLabel}`,
      `       公式：${samDer.formulaExpr}`,
      ...samDer.steps.map((s) => `       ${s}`),
      `       結果：${samDer.resultLine}`,
      `[中小度] SaD*(T) = SaD${res.nearFaultActive ? ',base' : ''}(T) / ${res.moderateDivisor} = ${res.baseSaDStruct.toFixed(4)} / ${res.moderateDivisor} = ${res.saDModerateStruct.toFixed(4)} g`,
    ],
    'blue'
  );

  // 五、結構系統地震力折減係數與三種水平設計地震力核算
  composer.drawSectionHeading('五、結構系統折減係數與三種設計地震力核算（規範 2.9 & 2.10 節）');
  composer.drawCalloutBox(
    '5.1 韌性折減係數 Fu(Ra)、FuM(R) 與修正譜加速度比值推導',
    [
      `容許韌性容量 Ra = 1 + (${res.R.toFixed(2)} - 1) / ${res.isTaipei ? '2.0' : '1.5'} = ${res.Ra.toFixed(3)}（${res.isTaipei ? '公式 2-11 臺北盆地' : '公式 2-10 一般／近斷層'}）`,
      `設計地震 Fu(Ra) [${fuDbeDer.zoneLabel}]：${fuDbeDer.formulaExpr}`,
      ...fuDbeDer.steps.map((s) => `  ${s}`),
      `  => ${fuDbeDer.resultLine}`,
      `  => SaD / Fu = ${res.saDStruct.toFixed(4)} / ${res.fuDbe.toFixed(3)} = ${res.sadFuRatio.toFixed(4)}  |  ${describeRatioModification(res.sadFuRatio, res.sadFuM, 'SaD/Fu')}`,
      `最大考量 FuM(R) [${fuMceDer.zoneLabel}]：${fuMceDer.formulaExpr}`,
      ...fuMceDer.steps.map((s) => `  ${s}`),
      `  => ${fuMceDer.resultLine}`,
      `  => SaM / FuM = ${res.saMStruct.toFixed(4)} / ${res.fuMce.toFixed(3)} = ${res.samFumRatio.toFixed(4)}  |  ${describeRatioModification(res.samFumRatio, res.samFumM, 'SaM/FuM')}`,
    ],
    'slate'
  );

  const govIdx = res.controllingKey === 'V' ? 0 : res.controllingKey === 'V_star' ? 1 : 2;
  composer.drawTable(
    ['檢核項目', '規範計算式', '地震力 (tf)', '係數 C = V/W', '判定'],
    [
      [
        'V（設計地震力）',
        `[I / (1.4αy)] × (SaD/Fu)m × W`,
        res.V.toFixed(2),
        (res.V / Math.max(1e-9, res.weight)).toFixed(4),
        govIdx === 0 ? '★ 控制值' : '—',
      ],
      [
        'V*（中小度地震力）',
        `[(I·Fu) / (${vStarDivisor}αy)] × (SaD/Fu)m${res.nearFaultActive ? ',base' : ''} × W`,
        res.VStar.toFixed(2),
        (res.VStar / Math.max(1e-9, res.weight)).toFixed(4),
        govIdx === 1 ? '★ 控制值' : '—',
      ],
      [
        'Vm（最大考量地震力）',
        `[I / (1.4αy)] × (SaM/FuM)m × W`,
        res.Vm.toFixed(2),
        (res.Vm / Math.max(1e-9, res.weight)).toFixed(4),
        govIdx === 2 ? '★ 控制值' : '—',
      ],
    ],
    {
      colWidths: [22, 36, 15, 14, 13],
      alignments: ['left', 'left', 'right', 'right', 'center'],
      highlightRowIndex: govIdx,
      monoCols: [2, 3],
    }
  );

  const cRatio = res.weight > 0 ? res.Vd / res.weight : 0;
  composer.drawCalloutBox(
    `最小水平設計地震力判定結果：Vd = max(V, V*, Vm) = ${res.Vd.toFixed(2)} tf（C = ${cRatio.toFixed(4)}）`,
    [`控制公式：${res.controllingFormula}`],
    'blue',
    false
  );

  // 六、設計反應譜曲線圖
  composer.drawSectionHeading('六、設計、最大考量與中小度地震反應譜圖');
  await composer.drawChartImage(
    spectrumChart,
    `圖 6-1：${res.locationLabel} 設計地震 (DBE)、最大考量地震 (MCE) 與中小度地震 (SaD*) 反應譜曲線圖（ξ = ${res.dampingRatio.toFixed(1)}%）`,
    320
  );

  // 七、地下部分水平震度與地震力（規範 2.12 節）
  composer.drawSectionHeading('七、地下部分水平震度與地震力（規範 2.12 節）');
  composer.drawTable(
    ['深度 H (m)', '有效深度 H_eff (m)', '深度折減 (1-H/40)', '設計震度 K', '中小度 K*', '最大考量 KM'],
    bf.depthTable.map((row) => [
      row.depthM.toFixed(1),
      row.effectiveDepthM.toFixed(1),
      row.depthFactor.toFixed(3),
      row.kDesign.toFixed(4),
      row.kModerate.toFixed(4),
      row.kMce.toFixed(4),
    ]),
    {
      colWidths: [16, 18, 18, 16, 16, 16],
      alignments: ['right', 'right', 'right', 'right', 'right', 'right'],
      monoCols: [0, 1, 2, 3, 4, 5],
      compact: true,
    }
  );
  composer.drawParagraph(
    `本案地下深度 H = ${bf.depthM.toFixed(1)} m（H_eff = ${bf.effectiveDepthM.toFixed(1)} m），地下重量 Wb = ${bf.basementWeight.toFixed(1)} tf：設計震度 K = ${bf.kDesign.toFixed(4)}，地下地震力 Fb = ${bf.forceDesign.toFixed(2)} tf（Fb* = ${bf.forceModerate.toFixed(2)} tf，Fb,M = ${bf.forceMce.toFixed(2)} tf）。`
  );

  // 八、層間位移角、建築物間隔與垂直地震力（規範 2.16 & 2.18 節）
  composer.drawSectionHeading('八、層間位移角、建築物間隔與垂直地震力（規範 2.16 & 2.18 節）');
  composer.drawTable(
    ['規範檢核項目', '計算採用值', '公式與規範依據'],
    [
      ['位移角檢核地震力 V_drift', `${df.vDrift.toFixed(2)} tf（C=${df.cDrift.toFixed(4)}）`, `αy × V*（為 Vd 之 ${(df.scaleRatioToVd * 100).toFixed(1)}%，規範 2.16.1 節）`],
      ['容許層間相對側向位移角上限', 'Δ / h ≤ 0.005（0.5%）', '須計及平移與扭轉位移（規範 2.16.1 節）'],
      ['建築物之間隔檢核係數（2.16.2 節）', `${df.separationMultiplier.toFixed(3)}（1.4αyRa = ${df.inelasticAmplification.toFixed(3)}）`, '0.6 × 1.4 × αy × Ra（依公式 2-3 位移放大，必要時計入 P-Δ 效應）'],
      ['柱垂直地震力計算公式（2.18 節解說）', vf.formulaText, vf.regionNote],
      ['柱垂直地震力單位長度係數', `${vf.columnUnitLengthCoeff.toFixed(4)}（× 柱單位長度重量）`, `代入：${vf.substitutionText}`],
    ],
    { colWidths: [30, 28, 42], monoCols: [1] }
  );

  // 九、樓層地震力豎向分配、基底剪力與傾倒力矩（規範 2.11 & 2.15 節）
  composer.drawSectionHeading('九、樓層地震力豎向分配、基底剪力與傾倒力矩（規範 2.11 & 2.15 節）');
  composer.drawParagraph(
    `依規範公式 (2-17) 與 (2-18) 分配最小水平設計地震力 Vd = ${vd.baseShear.toFixed(2)} tf 至地上 ${vd.storyCount} 層（${vd.ftFormulaNote}，頂層外加集中橫力 Ft = ${vd.ft.toFixed(2)} tf）。傾倒力矩依公式 (2-21) 與表 2-8 折減因子 τ 計算，基底剪力 V_base = ${vd.baseShear.toFixed(2)} tf，基底傾倒力矩 M0 = ${vd.baseOverturningMoment.toFixed(1)} tf·m（τ = ${vd.baseTau.toFixed(2)}，合力作用高度 Heff = ${vd.effectiveForceHeight.toFixed(2)} m）。`
  );

  await composer.drawChartImage(
    storyChart,
    `圖 9-1：各樓層重量 (Wx)、地震力分佈曲線 (Fx+Ft)、樓層剪力 (Vx) 與傾倒力矩 (Mx) 視覺化立面圖`,
    325
  );

  const storyRows: string[][] = [...vd.stories]
    .reverse()
    .map((s) => [
      `${s.floorLabel} (${s.storyLabel})`,
      s.elevation.toFixed(2),
      s.weight.toFixed(1),
      s.wh.toFixed(1),
      s.fx.toFixed(2),
      s.ft > 0 ? s.ft.toFixed(2) : '—',
      s.totalForce.toFixed(2),
      s.storyShear.toFixed(2),
      s.tau.toFixed(2),
      s.overturningMoment.toFixed(1),
    ]);

  storyRows.push([
    '1F 基底 (GL)',
    '0.00',
    vd.totalWeight.toFixed(1),
    vd.sumWh.toFixed(1),
    vd.distributedForceTotal.toFixed(2),
    vd.ft.toFixed(2),
    vd.baseShear.toFixed(2),
    vd.baseShear.toFixed(2),
    vd.baseTau.toFixed(2),
    vd.baseOverturningMoment.toFixed(1),
  ]);

  composer.drawTable(
    ['樓層', 'hx(m)', 'Wx(tf)', 'Wx·hx', 'Fx(tf)', 'Ft(tf)', '合計橫力', '剪力 Vx', 'τ', '傾倒力矩 Mx'],
    storyRows,
    {
      colWidths: [13, 8, 9, 11, 9, 8, 10, 10, 7, 15],
      alignments: ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right'],
      highlightRowIndex: storyRows.length - 1,
      monoCols: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      compact: true,
    }
  );

  // 十、反應譜關鍵週期譜值對照表
  composer.drawSectionHeading('十、設計、中小度與最大考量反應譜關鍵週期表');
  const keyPeriods = Array.from(
    new Set([
      0.0,
      Number(res.tsD.toFixed(3)),
      Number(res.T0Damped.toFixed(3)),
      Number(res.usedPeriod.toFixed(3)),
      0.5,
      1.0,
      1.5,
      2.0,
      Number(res.tlD.toFixed(3)),
      3.0,
      4.0,
    ])
  )
    .filter((t) => t >= 0 && t <= res.tMax)
    .sort((a, b) => a - b);

  const sampleAt = (t: number, arr: number[]): number => {
    if (res.tValues.length === 0) return 0;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < res.tValues.length; i++) {
      const diff = Math.abs(res.tValues[i] - t);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return arr[bestIdx] ?? 0;
  };

  composer.drawTable(
    ['週期 T (sec)', '設計譜 SaD (g)', '中小度 SaD* (g)', '最大考量 SaM (g)', '備註'],
    keyPeriods.map((t) => {
      const note =
        Math.abs(t - res.usedPeriod) < 0.002
          ? '★ 結構基本週期 T'
          : Math.abs(t - res.tsD) < 0.002
            ? '0.2 T0D 轉折點'
            : Math.abs(t - res.T0Damped) < 0.002
              ? 'T0D 轉換週期'
              : Math.abs(t - res.tlD) < 0.002
                ? '2.5 T0D 長週期界限'
                : t === 0
                  ? '短週期起始 (0.4 SDS/Bs)'
                  : '—';
      return [
        t.toFixed(3),
        sampleAt(t, res.saDValues).toFixed(4),
        sampleAt(t, res.saDModerateValues).toFixed(4),
        sampleAt(t, res.saMValues).toFixed(4),
        note,
      ];
    }),
    {
      colWidths: [16, 18, 18, 18, 30],
      alignments: ['right', 'right', 'right', 'right', 'left'],
      monoCols: [0, 1, 2, 3],
      compact: true,
    }
  );

  // Engineering Sign-off Block
  composer.addGap(4);
  composer.drawSignatureBlock();

  const safeName = title.replace(/[\\/:*?"<>|]/g, '_');
  composer.save(`${safeName}_耐震計算書.pdf`);
}
