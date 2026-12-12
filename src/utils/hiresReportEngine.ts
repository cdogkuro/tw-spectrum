import { jsPDF } from 'jspdf';
import { APP_VERSION } from '../config/version';

export interface HiResImageAsset {
  title: string;
  subtitle?: string;
  bytes: Uint8Array;
  dataUrl: string;
  /** Raster pixel width (logicalWidth * scale) */
  pixelWidth: number;
  /** Raster pixel height (logicalHeight * scale) */
  pixelHeight: number;
  /** Display width in Word points/px (~540 for A4 content width) */
  width: number;
  /** Display height in Word points/px */
  height: number;
}

export type PdfCellAlign = 'left' | 'center' | 'right';

export interface PdfTableOptions {
  colWidths?: number[];
  alignments?: PdfCellAlign[];
  highlightRowIndex?: number;
  compact?: boolean;
  monoCols?: number[];
}

export interface PdfKpiItem {
  label: string;
  value: string;
  sub?: string;
  accent?: 'navy' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet';
}

export function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeFileName(name: string, fallback = '計算書'): string {
  const cleaned = (name || '').trim().replace(/[\\/:*?"<>|]/g, '_');
  return cleaned || fallback;
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 4000);
}

export function bytesToPngDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Renders an SVG markup string into a crisp 300-DPI equivalent PNG buffer + Data URL
 * suitable for both Microsoft Word (.docx) ImageRun and jsPDF high-res figures.
 */
export async function svgStringToHiResPng(
  svgString: string,
  options: {
    title: string;
    subtitle?: string;
    logicalWidth: number;
    logicalHeight: number;
    displayWidth?: number;
    scale?: number;
    backgroundColor?: string;
  }
): Promise<HiResImageAsset | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const scale = options.scale ?? 3; // 3x HiDPI (~288-300 DPI print clarity)
  const bg = options.backgroundColor ?? '#FFFFFF';
  const pixelWidth = Math.round(options.logicalWidth * scale);
  const pixelHeight = Math.round(options.logicalHeight * scale);
  const displayWidth = options.displayWidth ?? 540;
  const displayHeight = Math.round((displayWidth * options.logicalHeight) / options.logicalWidth);

  try {
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = (err) => reject(err);
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, pixelWidth, pixelHeight);
      ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);
      const dataUrl = canvas.toDataURL('image/png');
      const bytes = dataUrlToBytes(dataUrl);
      return {
        title: options.title,
        subtitle: options.subtitle,
        bytes,
        dataUrl,
        pixelWidth,
        pixelHeight,
        width: displayWidth,
        height: displayHeight,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/**
 * Captures a live DOM SVG element into a 3x HiDPI PNG buffer + Data URL.
 */
export async function svgElementToHiResPng(
  svgEl: SVGSVGElement,
  options: {
    title: string;
    subtitle?: string;
    backgroundColor?: string;
    scale?: number;
    displayWidth?: number;
  }
): Promise<HiResImageAsset | null> {
  try {
    const rect = svgEl.getBoundingClientRect();
    const logicalWidth = Math.max(760, Math.round(rect.width || 880));
    const logicalHeight = Math.max(380, Math.round(rect.height || 430));
    const scale = options.scale ?? 3;
    const pixelWidth = Math.round(logicalWidth * scale);
    const pixelHeight = Math.round(logicalHeight * scale);
    const cloned = svgEl.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    cloned.setAttribute('width', String(pixelWidth));
    cloned.setAttribute('height', String(pixelHeight));
    if (!cloned.getAttribute('viewBox')) {
      cloned.setAttribute('viewBox', `0 0 ${Math.round(rect.width || 880)} ${Math.round(rect.height || 430)}`);
    }
    const svgString = new XMLSerializer().serializeToString(cloned);
    return await svgStringToHiResPng(svgString, {
      title: options.title,
      subtitle: options.subtitle,
      logicalWidth,
      logicalHeight,
      displayWidth: options.displayWidth ?? 540,
      scale,
      backgroundColor: options.backgroundColor ?? '#FFFFFF',
    });
  } catch {
    return null;
  }
}

const SANS_FONT =
  '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", "Source Han Sans TC", -apple-system, BlinkMacSystemFont, sans-serif';
const MONO_FONT =
  '"JetBrains Mono", "SFMono-Regular", Menlo, Consolas, "Noto Sans TC", monospace';

const PDF_COLORS = {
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
  roseBg: '#FFF1F2',
  roseBorder: '#FECDD3',
  emerald: '#047857',
  emeraldBg: '#ECFDF5',
  emeraldBorder: '#A7F3D0',
  violet: '#6D28D9',
  white: '#FFFFFF',
};

const PAGE_W = 794; // A4 portrait logical width
const PAGE_H = 1123; // A4 portrait logical height
const PDF_SCALE = 3; // 3x HiDPI -> 2382 x 3369 px (~288 DPI print sharpness)
const MARGIN_X = 44;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 50;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const MAX_Y = PAGE_H - MARGIN_BOTTOM;

function loadHtmlImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export interface EngineeringPdfConfig {
  docTitle: string;
  headerRightText: string;
  footerLeftText: string;
  dateStr?: string;
  appVersion?: string;
}

/**
 * Shared 300-DPI A4 Engineering PDF Calculation Book Composer.
 * Supports full Traditional Chinese typography, structured engineering tables,
 * math/formula boxes, callouts, and razor-sharp HiDPI structural diagrams.
 */
export class EngineeringPdfComposer {
  private pages: HTMLCanvasElement[] = [];
  private ctx!: CanvasRenderingContext2D;
  private y = MARGIN_TOP;
  private readonly docTitle: string;
  private readonly headerRightText: string;
  private readonly footerLeftText: string;
  private readonly dateStr: string;
  private readonly appVersion: string;

  constructor(config: EngineeringPdfConfig) {
    this.docTitle = config.docTitle;
    this.headerRightText = config.headerRightText;
    this.footerLeftText = config.footerLeftText;
    this.appVersion = config.appVersion ?? APP_VERSION;
    this.dateStr =
      config.dateStr ??
      new Date().toLocaleDateString('zh-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    this.newPage();
  }

  public static async waitForFonts(): Promise<void> {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // ignore font loading timeout
      }
    }
  }

  public get contentWidth(): number {
    return CONTENT_W;
  }

  public newPage(): void {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W * PDF_SCALE;
    canvas.height = PAGE_H * PDF_SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('無法建立 PDF 繪圖畫布');
    }
    ctx.scale(PDF_SCALE, PDF_SCALE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = PDF_COLORS.white;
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

  private setFont(
    size: number,
    weight: '400' | '500' | '600' | '700' = '400',
    mono = false
  ): void {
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

  private drawRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill?: string,
    stroke?: string,
    lineWidth = 1
  ): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  public drawCoverHeader(
    title: string,
    subtitle: string,
    kpis: PdfKpiItem[],
    badgeText?: string
  ): void {
    const x = MARGIN_X;
    const bannerH = badgeText ? 104 : 88;
    this.drawRoundedRect(x, this.y, CONTENT_W, bannerH, 8, PDF_COLORS.navy);

    // Subtle accent stripe at bottom
    this.ctx.fillStyle = '#38BDF8';
    this.ctx.fillRect(x, this.y + bannerH - 4, CONTENT_W, 4);

    let textY = this.y + 14;
    if (badgeText) {
      this.setFont(9, '600', false);
      this.ctx.fillStyle = '#BAE6FD';
      this.ctx.fillText(badgeText, x + 18, textY);
      textY += 16;
    }

    this.setFont(18, '700', false);
    this.ctx.fillStyle = PDF_COLORS.white;
    const titleLines = this.wrapText(title, CONTENT_W - 140);
    this.ctx.fillText(titleLines[0] || title, x + 18, textY);

    // Right date + version stamp
    this.setFont(8.8, '500', true);
    this.ctx.fillStyle = '#E0F2FE';
    const stamp = `${this.dateStr} · ${this.appVersion}`;
    const sw = this.ctx.measureText(stamp).width;
    this.ctx.fillText(stamp, x + CONTENT_W - 18 - sw, this.y + 16);

    textY += 28;
    this.setFont(9.5, '400', false);
    this.ctx.fillStyle = '#DBEAFE';
    const subLines = this.wrapText(subtitle, CONTENT_W - 36);
    subLines.slice(0, 2).forEach((ln, idx) => {
      this.ctx.fillText(ln, x + 18, textY + idx * 14);
    });

    this.y += bannerH + 12;

    if (kpis.length > 0) {
      const cols = Math.min(4, kpis.length);
      const gap = 8;
      const cardW = (CONTENT_W - gap * (cols - 1)) / cols;
      const cardH = 58;
      const accentMap: Record<NonNullable<PdfKpiItem['accent']>, string> = {
        navy: PDF_COLORS.navy,
        blue: PDF_COLORS.blue,
        emerald: PDF_COLORS.emerald,
        amber: '#D97706',
        rose: PDF_COLORS.rose,
        violet: PDF_COLORS.violet,
      };

      for (let i = 0; i < kpis.length; i += cols) {
        this.ensureSpace(cardH + 10);
        const rowItems = kpis.slice(i, i + cols);
        rowItems.forEach((kpi, j) => {
          const cx = x + j * (cardW + gap);
          const cy = this.y;
          this.drawRoundedRect(cx, cy, cardW, cardH, 6, PDF_COLORS.zebraBg, PDF_COLORS.border);
          const barColor = accentMap[kpi.accent ?? 'blue'];
          this.ctx.fillStyle = barColor;
          this.ctx.fillRect(cx + 1, cy + 8, 3, cardH - 16);

          this.setFont(8.5, '600', false);
          this.ctx.fillStyle = PDF_COLORS.muted;
          this.ctx.fillText(kpi.label, cx + 11, cy + 8, cardW - 18);

          this.setFont(13.5, '700', true);
          this.ctx.fillStyle = PDF_COLORS.ink;
          this.ctx.fillText(kpi.value, cx + 11, cy + 23, cardW - 18);

          if (kpi.sub) {
            this.setFont(7.8, '400', false);
            this.ctx.fillStyle = PDF_COLORS.muted;
            this.ctx.fillText(kpi.sub, cx + 11, cy + 42, cardW - 18);
          }
        });
        this.y += cardH + 8;
      }
      this.y += 4;
    }
  }

  public drawSectionTitle(text: string, pageBreakBefore = false): void {
    if (pageBreakBefore && this.y > MARGIN_TOP + 20) {
      this.newPage();
    } else {
      this.ensureSpace(36);
    }
    this.y += 6;
    const x = MARGIN_X;
    this.drawRoundedRect(x, this.y, CONTENT_W, 24, 4, PDF_COLORS.blueBg, PDF_COLORS.blueBorder);
    this.ctx.fillStyle = PDF_COLORS.navy;
    this.ctx.fillRect(x, this.y, 4, 24);
    this.setFont(11.5, '700', false);
    this.ctx.fillStyle = PDF_COLORS.navy;
    this.ctx.fillText(text, x + 12, this.y + 6);
    this.y += 30;
  }

  public drawSubTitle(text: string): void {
    this.ensureSpace(24);
    this.y += 3;
    this.setFont(10.2, '700', false);
    this.ctx.fillStyle = PDF_COLORS.blue;
    const lines = this.wrapText(text, CONTENT_W);
    for (const ln of lines) {
      this.ensureSpace(16);
      this.ctx.fillText(ln, MARGIN_X, this.y);
      this.y += 15;
    }
    this.y += 2;
  }

  public drawParagraph(
    text: string,
    options?: { bold?: boolean; color?: string; indent?: number; size?: number; mono?: boolean }
  ): void {
    const size = options?.size ?? 9.2;
    const lineH = Math.round(size * 1.52);
    const indent = options?.indent ?? 0;
    this.setFont(size, options?.bold ? '700' : '400', Boolean(options?.mono));
    const lines = this.wrapText(text, CONTENT_W - indent);
    this.ctx.fillStyle = options?.color ?? PDF_COLORS.body;
    for (const ln of lines) {
      this.ensureSpace(lineH + 2);
      this.ctx.fillText(ln, MARGIN_X + indent, this.y);
      this.y += lineH;
    }
    this.y += 3;
  }

  public drawFormulaBox(text: string, label?: string): void {
    const padX = 12;
    const padY = 7;
    const innerW = CONTENT_W - padX * 2 - 4;
    this.setFont(8.8, '500', true);
    const lines = this.wrapText(text, innerW);
    const labelH = label ? 14 : 0;
    const lineH = 13.5;
    const boxH = padY * 2 + labelH + lines.length * lineH;

    if (boxH > MAX_Y - MARGIN_TOP - 20) {
      // Very long multi-line formula/matrix: render line-by-line across pages
      if (label) {
        this.drawParagraph(label, { bold: true, color: PDF_COLORS.blue, size: 8.8 });
      }
      for (const ln of lines) {
        this.ensureSpace(lineH + 2);
        this.setFont(8.5, '400', true);
        this.ctx.fillStyle = PDF_COLORS.ink;
        this.ctx.fillText(ln, MARGIN_X + 10, this.y);
        this.y += lineH;
      }
      this.y += 4;
      return;
    }

    this.ensureSpace(boxH + 6);
    const x = MARGIN_X;
    this.drawRoundedRect(x, this.y, CONTENT_W, boxH, 4, '#F8FAFC', PDF_COLORS.border);
    this.ctx.fillStyle = PDF_COLORS.blue;
    this.ctx.fillRect(x, this.y, 3.5, boxH);

    let cy = this.y + padY;
    if (label) {
      this.setFont(8.5, '700', false);
      this.ctx.fillStyle = PDF_COLORS.blue;
      this.ctx.fillText(label, x + padX, cy);
      cy += labelH;
    }
    this.setFont(8.8, '500', true);
    this.ctx.fillStyle = PDF_COLORS.ink;
    for (const ln of lines) {
      this.ctx.fillText(ln, x + padX, cy);
      cy += lineH;
    }
    this.y += boxH + 6;
  }

  public drawCallout(
    title: string,
    lines: string[],
    tone: 'info' | 'ok' | 'warning' = 'info'
  ): void {
    const palette =
      tone === 'ok'
        ? { bg: PDF_COLORS.emeraldBg, border: PDF_COLORS.emeraldBorder, accent: PDF_COLORS.emerald, text: '#065F46' }
        : tone === 'warning'
          ? { bg: PDF_COLORS.amberBg, border: PDF_COLORS.amberBorder, accent: '#D97706', text: PDF_COLORS.amberText }
          : { bg: PDF_COLORS.blueBg, border: PDF_COLORS.blueBorder, accent: PDF_COLORS.blue, text: '#1E3A8A' };

    const padX = 12;
    const padY = 8;
    const innerW = CONTENT_W - padX * 2 - 4;
    this.setFont(8.8, '400', false);
    const wrappedLines: string[] = [];
    for (const raw of lines) {
      wrappedLines.push(...this.wrapText(raw, innerW));
    }
    const lineH = 13.5;
    const titleH = title ? 15 : 0;
    const boxH = padY * 2 + titleH + wrappedLines.length * lineH;

    this.ensureSpace(Math.min(boxH + 6, 220));
    const x = MARGIN_X;
    this.drawRoundedRect(x, this.y, CONTENT_W, boxH, 5, palette.bg, palette.border);
    this.ctx.fillStyle = palette.accent;
    this.ctx.fillRect(x, this.y, 4, boxH);

    let cy = this.y + padY;
    if (title) {
      this.setFont(9.2, '700', false);
      this.ctx.fillStyle = palette.accent;
      this.ctx.fillText(title, x + padX, cy);
      cy += titleH;
    }
    this.setFont(8.7, '400', false);
    this.ctx.fillStyle = palette.text;
    for (const ln of wrappedLines) {
      this.ctx.fillText(ln, x + padX, cy);
      cy += lineH;
    }
    this.y += boxH + 7;
  }

  public drawTable(headers: string[], rows: string[][], options?: PdfTableOptions): void {
    if (headers.length === 0) return;
    const colCount = headers.length;
    const compact = options?.compact ?? colCount >= 7;
    const fontSize = compact ? 7.8 : 8.5;
    const lineH = compact ? 11.2 : 12.6;
    const padX = compact ? 5 : 7;
    const padY = compact ? 4.5 : 5.5;

    let colWidths: number[];
    if (options?.colWidths && options.colWidths.length === colCount) {
      const sum = options.colWidths.reduce((s, v) => s + v, 0);
      colWidths = options.colWidths.map((w) => (w / sum) * CONTENT_W);
    } else {
      // Heuristic proportional widths based on header & sample text length
      const weights = headers.map((h, ci) => {
        let maxLen = Math.min(28, h.length + 2);
        for (let r = 0; r < Math.min(rows.length, 12); r++) {
          const cellLen = String(rows[r]?.[ci] ?? '').length;
          if (cellLen > maxLen) maxLen = Math.min(34, cellLen);
        }
        return Math.max(5, maxLen);
      });
      const sumW = weights.reduce((s, w) => s + w, 0);
      colWidths = weights.map((w) => (w / sumW) * CONTENT_W);
    }

    const drawHeaderRow = () => {
      this.setFont(fontSize, '700', false);
      const wrappedHeaders = headers.map((h, i) => this.wrapText(h, Math.max(20, colWidths[i] - padX * 2)));
      const maxLines = Math.max(1, ...wrappedHeaders.map((w) => w.length));
      const rowH = padY * 2 + maxLines * lineH;
      this.ensureSpace(rowH + 18);

      let cx = MARGIN_X;
      for (let i = 0; i < colCount; i++) {
        const w = colWidths[i];
        this.ctx.fillStyle = PDF_COLORS.navy;
        this.ctx.fillRect(cx, this.y, w, rowH);
        this.ctx.strokeStyle = '#3B5998';
        this.ctx.lineWidth = 0.6;
        this.ctx.strokeRect(cx, this.y, w, rowH);

        this.setFont(fontSize, '700', false);
        this.ctx.fillStyle = PDF_COLORS.white;
        const lines = wrappedHeaders[i];
        lines.forEach((ln, li) => {
          const tw = this.ctx.measureText(ln).width;
          const tx = cx + Math.max(padX, (w - tw) / 2);
          this.ctx.fillText(ln, tx, this.y + padY + li * lineH);
        });
        cx += w;
      }
      this.y += rowH;
    };

    drawHeaderRow();

    rows.forEach((row, rIdx) => {
      const isHighlight = options?.highlightRowIndex === rIdx;
      const wrappedCells = headers.map((_, i) => {
        const isMono = options?.monoCols?.includes(i) ?? false;
        this.setFont(fontSize, isHighlight ? '700' : '400', isMono);
        return this.wrapText(String(row[i] ?? ''), Math.max(20, colWidths[i] - padX * 2));
      });
      const maxLines = Math.max(1, ...wrappedCells.map((w) => w.length));
      const rowH = padY * 2 + maxLines * lineH;

      if (this.y + rowH > MAX_Y) {
        this.newPage();
        drawHeaderRow();
      }

      let cx = MARGIN_X;
      const rowBg = isHighlight
        ? PDF_COLORS.blueBg
        : rIdx % 2 === 1
          ? PDF_COLORS.zebraBg
          : PDF_COLORS.white;

      for (let i = 0; i < colCount; i++) {
        const w = colWidths[i];
        const isMono = options?.monoCols?.includes(i) ?? false;
        const align = options?.alignments?.[i] ?? (isMono ? 'right' : 'left');

        this.ctx.fillStyle = rowBg;
        this.ctx.fillRect(cx, this.y, w, rowH);
        this.ctx.strokeStyle = PDF_COLORS.border;
        this.ctx.lineWidth = 0.55;
        this.ctx.strokeRect(cx, this.y, w, rowH);

        this.setFont(fontSize, isHighlight ? '700' : '400', isMono);
        this.ctx.fillStyle = isHighlight ? PDF_COLORS.navy : PDF_COLORS.ink;
        const lines = wrappedCells[i];
        lines.forEach((ln, li) => {
          const tw = this.ctx.measureText(ln).width;
          let tx = cx + padX;
          if (align === 'right') {
            tx = cx + w - padX - tw;
          } else if (align === 'center') {
            tx = cx + Math.max(padX, (w - tw) / 2);
          }
          this.ctx.fillText(ln, tx, this.y + padY + li * lineH);
        });
        cx += w;
      }
      this.y += rowH;
    });

    this.y += 8;
  }

  public async drawChartImage(
    imgAsset: { dataUrl: string; width: number; height: number },
    caption?: string,
    subtitle?: string,
    maxHeight = 355
  ): Promise<void> {
    const htmlImg = await loadHtmlImage(imgAsset.dataUrl);
    if (!htmlImg) return;

    const aspect = (htmlImg.naturalHeight || imgAsset.height) / Math.max(1, htmlImg.naturalWidth || imgAsset.width);
    const framePad = 8;
    let drawW = CONTENT_W - framePad * 2;
    let drawH = drawW * aspect;
    if (drawH > maxHeight) {
      drawH = maxHeight;
      drawW = drawH / aspect;
    }

    const captionH = caption ? 16 : 0;
    const subH = subtitle ? 13 : 0;
    const totalH = drawH + framePad * 2 + captionH + subH + 8;

    this.ensureSpace(totalH + 6);

    const frameX = MARGIN_X;
    const frameY = this.y;
    const frameH = drawH + framePad * 2 + captionH + subH;
    this.drawRoundedRect(frameX, frameY, CONTENT_W, frameH, 6, PDF_COLORS.white, PDF_COLORS.border);

    let cy = frameY + framePad;
    if (caption) {
      this.setFont(9.2, '700', false);
      this.ctx.fillStyle = PDF_COLORS.navy;
      this.ctx.fillText(caption, frameX + framePad + 2, cy);
      cy += captionH;
    }
    if (subtitle) {
      this.setFont(8, '400', false);
      this.ctx.fillStyle = PDF_COLORS.muted;
      this.ctx.fillText(subtitle, frameX + framePad + 2, cy);
      cy += subH;
    }

    const imgX = frameX + (CONTENT_W - drawW) / 2;
    this.ctx.drawImage(htmlImg, imgX, cy, drawW, drawH);
    this.y = frameY + frameH + 10;
  }

  public save(filename: string): void {
    const totalPages = this.pages.length;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    // Use lossless PNG for crisp engineering lines on <=12 pages; ultra-high quality JPEG 0.96 for huge decks
    const usePng = totalPages <= 12;

    this.pages.forEach((canvas, idx) => {
      const pageNum = idx + 1;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        // Running header on pages 2+
        if (pageNum > 1) {
          ctx.font = `600 8.5px ${SANS_FONT}`;
          ctx.fillStyle = PDF_COLORS.muted;
          ctx.textBaseline = 'top';
          ctx.fillText(this.docTitle, MARGIN_X, 20, CONTENT_W * 0.56);

          const rw = ctx.measureText(this.headerRightText).width;
          ctx.fillText(this.headerRightText, MARGIN_X + CONTENT_W - rw, 20);

          ctx.beginPath();
          ctx.moveTo(MARGIN_X, 36);
          ctx.lineTo(MARGIN_X + CONTENT_W, 36);
          ctx.strokeStyle = PDF_COLORS.borderLight;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }

        // Running footer on every page
        const footerRuleY = PAGE_H - 36;
        ctx.beginPath();
        ctx.moveTo(MARGIN_X, footerRuleY);
        ctx.lineTo(MARGIN_X + CONTENT_W, footerRuleY);
        ctx.strokeStyle = PDF_COLORS.borderLight;
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.font = `400 8px ${SANS_FONT}`;
        ctx.fillStyle = PDF_COLORS.muted;
        ctx.textBaseline = 'top';
        ctx.fillText(
          `${this.footerLeftText} · ${this.appVersion}`,
          MARGIN_X,
          footerRuleY + 8,
          CONTENT_W - 110
        );

        ctx.font = `600 8.4px ${MONO_FONT}`;
        const pageStr = `第 ${pageNum} 頁 / 共 ${totalPages} 頁`;
        const pw = ctx.measureText(pageStr).width;
        ctx.fillText(pageStr, MARGIN_X + CONTENT_W - pw, footerRuleY + 8);
        ctx.restore();
      }

      if (idx > 0) {
        doc.addPage('a4', 'portrait');
      }
      if (usePng) {
        const imgData = canvas.toDataURL('image/png');
        doc.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      } else {
        const imgData = canvas.toDataURL('image/jpeg', 0.96);
        doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }
    });

    const blob = doc.output('blob');
    triggerFileDownload(blob, filename);
  }
}
