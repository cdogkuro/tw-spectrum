import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { APP_VERSION } from '../../../config/version';
import {
  buildChapterHeading,
  buildEngineeringCoverPage,
  buildEngineeringFigureFrame,
  buildEngineeringFooter,
  buildEngineeringHeader,
  buildEngineeringSectionProps,
  buildFormulaDerivationCard,
  buildSpacerParagraph,
} from '../../../utils/engineeringDocxEngine';
import {
  EngineeringPdfComposer,
  escapeXml,
  sanitizeFileName,
  svgStringToHiResPng,
  triggerFileDownload,
  type HiResImageAsset,
  type PdfCellAlign,
} from '../../../utils/hiresReportEngine';
import type {
  Fem3DAnalysisResult,
  Model3D,
} from '../types/fem3d';

const TF_DIV = 9.80665;
const FONT = 'Microsoft JhengHei';
const MONO = 'Consolas';

function fmt(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '0';
  return Math.abs(val) < 1e-10 ? (0).toFixed(digits) : val.toFixed(digits);
}

interface Fem3DReportCharts {
  isoModeChart: HiResImageAsset | null;
  spectrumChart: HiResImageAsset | null;
  storyEnvelopeChart: HiResImageAsset | null;
}

/**
 * 圖 1：3D 構架等角投影與第一主振態變形圖（純向量 300-DPI SVG）
 */
function buildFem3DIsometricSvg(
  model: Model3D,
  result: Fem3DAnalysisResult
): string {
  const width = 860;
  const height = 430;

  const nodeMap = new Map(model.nodes.map((n, idx) => [n.id, { node: n, idx }]));
  const mode1 = result.modes[0];

  // Isometric projection helper (X right-down, Y left-down, Z up)
  const cos30 = Math.cos(Math.PI / 6);
  const sin30 = 0.45;
  const project = (x: number, y: number, z: number) => ({
    u: (x - y) * cos30,
    v: -(z - (x + y) * sin30),
  });

  // Characteristic span for deformation amplitude
  const xs = model.nodes.map((n) => n.x);
  const ys = model.nodes.map((n) => n.y);
  const zs = model.nodes.map((n) => n.z);
  const spanRef = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
    Math.max(...zs) - Math.min(...zs),
    3
  );
  const dispScale = mode1 && mode1.maxDisp > 1e-9 ? (spanRef * 0.14) / mode1.maxDisp : 0;

  const rawPoints: Array<{ u: number; v: number }> = [];
  model.nodes.forEach((n, idx) => {
    rawPoints.push(project(n.x, n.y, n.z));
    if (mode1 && dispScale > 0) {
      const dx = (mode1.fullShape[idx * 6] ?? 0) * dispScale;
      const dy = (mode1.fullShape[idx * 6 + 1] ?? 0) * dispScale;
      const dz = (mode1.fullShape[idx * 6 + 2] ?? 0) * dispScale;
      rawPoints.push(project(n.x + dx, n.y + dy, n.z + dz));
    }
  });

  const minU = Math.min(...rawPoints.map((p) => p.u), -1);
  const maxU = Math.max(...rawPoints.map((p) => p.u), 1);
  const minV = Math.min(...rawPoints.map((p) => p.v), -1);
  const maxV = Math.max(...rawPoints.map((p) => p.v), 1);

  const padL = 56;
  const padR = 230;
  const padT = 64;
  const padB = 34;
  const drawW = width - padL - padR;
  const drawH = height - padT - padB;
  const scale = Math.min(drawW / Math.max(maxU - minU, 1e-4), drawH / Math.max(maxV - minV, 1e-4)) * 0.92;
  const offsetX = padL + (drawW - (maxU - minU) * scale) / 2 - minU * scale;
  const offsetY = padT + (drawH - (maxV - minV) * scale) / 2 - minV * scale;

  const toScreen = (x: number, y: number, z: number) => {
    const p = project(x, y, z);
    return { x: offsetX + p.u * scale, y: offsetY + p.v * scale };
  };

  // Undeformed wireframe
  const undeformedLines: string[] = [];
  const deformedLines: string[] = [];

  for (const el of model.elements) {
    const ni = nodeMap.get(el.iNodeId);
    const nj = nodeMap.get(el.jNodeId);
    if (!ni || !nj) continue;
    const p1 = toScreen(ni.node.x, ni.node.y, ni.node.z);
    const p2 = toScreen(nj.node.x, nj.node.y, nj.node.z);
    const strokeW = el.role === 'column' ? 1.8 : el.role === 'brace' ? 1.2 : 1.4;
    undeformedLines.push(
      `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#94A3B8" stroke-width="${strokeW}" stroke-dasharray="4 3" opacity="0.8"/>`
    );

    if (mode1 && dispScale > 0) {
      const i0 = ni.idx * 6;
      const j0 = nj.idx * 6;
      const q1 = toScreen(
        ni.node.x + (mode1.fullShape[i0] ?? 0) * dispScale,
        ni.node.y + (mode1.fullShape[i0 + 1] ?? 0) * dispScale,
        ni.node.z + (mode1.fullShape[i0 + 2] ?? 0) * dispScale
      );
      const q2 = toScreen(
        nj.node.x + (mode1.fullShape[j0] ?? 0) * dispScale,
        nj.node.y + (mode1.fullShape[j0 + 1] ?? 0) * dispScale,
        nj.node.z + (mode1.fullShape[j0 + 2] ?? 0) * dispScale
      );
      const col =
        el.role === 'column' ? '#1D4ED8' : el.role === 'brace' ? '#059669' : '#2563EB';
      deformedLines.push(
        `<line x1="${q1.x.toFixed(1)}" y1="${q1.y.toFixed(1)}" x2="${q2.x.toFixed(1)}" y2="${q2.y.toFixed(1)}" stroke="${col}" stroke-width="${el.role === 'column' ? 2.4 : 1.9}" stroke-linecap="round"/>`
      );
    }
  }

  // Supports & nodes
  const supportMarks: string[] = [];
  for (const n of model.nodes) {
    const isRestrained = n.restraint[0] || n.restraint[1] || n.restraint[2];
    if (!isRestrained) continue;
    const p = toScreen(n.x, n.y, n.z);
    supportMarks.push(
      `<polygon points="${p.x.toFixed(1)},${(p.y + 1).toFixed(1)} ${(p.x - 6).toFixed(1)},${(p.y + 10).toFixed(1)} ${(p.x + 6).toFixed(1)},${(p.y + 10).toFixed(1)}" fill="#334155"/>`
    );
  }

  // Right-side summary card inside SVG
  const infoX = width - 212;
  const modeSummaryLines = mode1
    ? [
        `第 1 振態週期 T1：${fmt(mode1.periodSec, 4)} s`,
        `自然頻率 f1：${fmt(mode1.freqHz, 3)} Hz`,
        `主導行為：${mode1.dominantType}`,
        `X 向質量參與：${fmt(mode1.massRatioX, 1)}%`,
        `Y 向質量參與：${fmt(mode1.massRatioY, 1)}%`,
        `累計 ΣMx：${fmt(result.totalCumMassRatioX, 1)}%`,
        `累計 ΣMy：${fmt(result.totalCumMassRatioY, 1)}%`,
        `90% 規範檢核：${result.passes90PctMassRule ? '● 符合' : '✖ 未達'}`,
      ]
    : ['尚未求解振態資訊'];

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">3D 空間構架等角投影與第一主振態變形圖（Mode 1）</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">${escapeXml(model.title)} · ${result.totalNodes} 節點 / ${result.totalElements} 桿件 · 建築總高 ${fmt(result.buildingHeightM, 2)} m · 總地震重 ${fmt(model.unitSystem === 'tf-m' ? result.totalSeismicWeightKN / TF_DIV : result.totalSeismicWeightKN, 1)} ${model.unitSystem === 'tf-m' ? 'tf' : 'kN'}</text>

  <!-- Isometric viewport frame -->
  <rect x="18" y="52" width="${width - 244}" height="${height - 68}" rx="6" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>
  ${undeformedLines.join('\n')}
  ${deformedLines.join('\n')}
  ${supportMarks.join('\n')}

  <!-- Coordinate triad -->
  <g transform="translate(52, ${height - 46})">
    <line x1="0" y1="0" x2="26" y2="12" stroke="#DC2626" stroke-width="2"/>
    <text x="30" y="16" font-size="10" font-weight="700" fill="#DC2626">X</text>
    <line x1="0" y1="0" x2="-24" y2="12" stroke="#059669" stroke-width="2"/>
    <text x="-34" y="16" font-size="10" font-weight="700" fill="#059669">Y</text>
    <line x1="0" y1="0" x2="0" y2="-28" stroke="#2563EB" stroke-width="2"/>
    <text x="-4" y="-32" font-size="10" font-weight="700" fill="#2563EB">Z</text>
  </g>

  <!-- Right summary panel -->
  <rect x="${infoX}" y="52" width="194" height="${height - 68}" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  <text x="${infoX + 12}" y="74" font-size="11.5" font-weight="700" fill="#0F172A">動力特徵摘要</text>
  <line x1="${infoX + 12}" y1="82" x2="${infoX + 182}" y2="82" stroke="#CBD5E1" stroke-width="1"/>
  ${modeSummaryLines
    .map(
      (line, i) =>
        `<text x="${infoX + 12}" y="${102 + i * 22}" font-size="10.2" fill="#1E293B">${escapeXml(line)}</text>`
    )
    .join('\n')}
  <line x1="${infoX + 12}" y1="${height - 96}" x2="${infoX + 182}" y2="${height - 96}" stroke="#E2E8F0" stroke-width="1"/>
  <line x1="${infoX + 12}" y1="${height - 76}" x2="${infoX + 34}" y2="${height - 76}" stroke="#94A3B8" stroke-width="1.8" stroke-dasharray="4 3"/>
  <text x="${infoX + 40}" y="${height - 72}" font-size="9.5" fill="#475569">原始未變形構架</text>
  <line x1="${infoX + 12}" y1="${height - 56}" x2="${infoX + 34}" y2="${height - 56}" stroke="#1D4ED8" stroke-width="2.4"/>
  <text x="${infoX + 40}" y="${height - 52}" font-size="9.5" font-weight="600" fill="#1D4ED8">第 1 振態變形線</text>
  <line x1="${infoX + 12}" y1="${height - 36}" x2="${infoX + 34}" y2="${height - 36}" stroke="#059669" stroke-width="2.2"/>
  <text x="${infoX + 40}" y="${height - 32}" font-size="9.5" fill="#047857">斜撐構件 (Brace)</text>
</svg>`.trim();
}

/**
 * 圖 2：台灣耐震設計反應譜與 3D 模態落點圖
 */
function buildFem3DSpectrumSvg(result: Fem3DAnalysisResult): string {
  const width = 860;
  const height = 385;
  const padL = 68;
  const padR = 30;
  const padT = 56;
  const padB = 52;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const spec = result.spectrumSummary;
  const curve = spec.curve;
  const maxModeT = Math.max(...result.modes.map((m) => m.periodSec), 1.5);
  const maxT = Math.min(Math.max(maxModeT * 1.4, 3.0), curve[curve.length - 1]?.T ?? 4.0);
  const visible = curve.filter((p) => p.T <= maxT + 0.05);
  const maxSaRaw = Math.max(
    ...visible.map((p) => Math.max(p.SaElastic, p.SaDesign)),
    ...result.modes.map((m) => Math.max(m.SaElasticG, m.SaDesignG)),
    0.5
  );
  const yMax = Math.ceil(maxSaRaw * 10) / 10 + 0.1;

  const xOfT = (T: number) => padL + (Math.min(Math.max(T, 0), maxT) / maxT) * plotW;
  const yOfSa = (sa: number) => padT + plotH - (Math.min(Math.max(sa, 0), yMax) / yMax) * plotH;

  const gridParts: string[] = [];
  for (let i = 0; i <= 5; i++) {
    const val = (yMax * i) / 5;
    const y = yOfSa(val);
    gridParts.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`
    );
    gridParts.push(
      `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#475569" font-family="'Consolas','Courier New',monospace">${fmt(val, 2)}</text>`
    );
  }
  for (let t = 0; t <= maxT + 1e-6; t += 0.5) {
    const x = xOfT(t);
    gridParts.push(
      `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + plotH}" stroke="#F1F5F9" stroke-width="1"/>`
    );
    gridParts.push(
      `<text x="${x.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" font-size="10" fill="#475569" font-family="'Consolas','Courier New',monospace">${fmt(t, 1)}</text>`
    );
  }

  const elasticPts = visible.map((p) => `${xOfT(p.T).toFixed(1)},${yOfSa(p.SaElastic).toFixed(1)}`).join(' ');
  const designPts = visible.map((p) => `${xOfT(p.T).toFixed(1)},${yOfSa(p.SaDesign).toFixed(1)}`).join(' ');
  const designArea = [
    `${xOfT(0).toFixed(1)},${yOfSa(0).toFixed(1)}`,
    ...visible.map((p) => `${xOfT(p.T).toFixed(1)},${yOfSa(p.SaDesign).toFixed(1)}`),
    `${xOfT(visible[visible.length - 1]?.T ?? maxT).toFixed(1)},${yOfSa(0).toFixed(1)}`,
  ].join(' ');

  const cols = ['#DC2626', '#059669', '#D97706', '#7C3AED', '#0284C7'];
  const markers = result.modes.slice(0, Math.min(5, result.modes.length)).map((m, idx) => {
    const col = cols[idx % cols.length];
    const x = xOfT(m.periodSec);
    const yD = yOfSa(m.SaDesignG);
    const yE = yOfSa(m.SaElasticG);
    const lblY = Math.max(padT + 14, yD - 10 - (idx % 2) * 15);
    return `
      <line x1="${x.toFixed(1)}" y1="${yE.toFixed(1)}" x2="${x.toFixed(1)}" y2="${yOfSa(0).toFixed(1)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.75"/>
      <circle cx="${x.toFixed(1)}" cy="${yD.toFixed(1)}" r="4.6" fill="${col}" stroke="#FFFFFF" stroke-width="1.4"/>
      <text x="${(x + 5).toFixed(1)}" y="${lblY.toFixed(1)}" font-size="9.5" font-weight="700" fill="${col}">M${m.modeNumber} T=${fmt(m.periodSec, 2)}s (${fmt(m.SaDesignG, 3)}g)</text>
    `;
  });

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">台灣耐震設計反應譜與 3D 結構模態落點圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">${escapeXml(spec.locationLabel)} · ${escapeXml(spec.soilLabel)} · SDS=${fmt(spec.Sds, 3)} · SD1=${fmt(spec.Sd1, 3)} · R=${fmt(spec.R, 2)} · I=${fmt(spec.I, 2)}</text>
  <g transform="translate(${width - 260}, 16)">
    <line x1="0" y1="6" x2="22" y2="6" stroke="#64748B" stroke-width="2" stroke-dasharray="5 3"/>
    <text x="28" y="10" font-size="10" fill="#334155">彈性譜 SaE(T)</text>
    <line x1="120" y1="6" x2="142" y2="6" stroke="#2563EB" stroke-width="2.6"/>
    <text x="148" y="10" font-size="10" font-weight="700" fill="#1D4ED8">設計譜 SaD(T)</text>
  </g>
  ${gridParts.join('\n')}
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#334155" stroke-width="1.3"/>
  <polygon points="${designArea}" fill="#2563EB" fill-opacity="0.10"/>
  <polyline points="${elasticPts}" fill="none" stroke="#64748B" stroke-width="2" stroke-dasharray="6 4"/>
  <polyline points="${designPts}" fill="none" stroke="#2563EB" stroke-width="2.6"/>
  ${markers.join('\n')}
  <text x="${padL + plotW / 2}" y="${height - 12}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">結構週期 T (sec)</text>
  <text x="18" y="${padT + plotH / 2}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155" transform="rotate(-90 18 ${padT + plotH / 2})">譜加速度 Sa (g)</text>
</svg>`.trim();
}

/**
 * 圖 3：各樓層設計動力剪力（X / Y）與層間變位角（5‰ 限值線）檢核圖
 */
function buildFem3DStoryEnvelopeSvg(
  model: Model3D,
  result: Fem3DAnalysisResult
): string {
  const width = 860;
  const height = 395;
  const isTf = model.unitSystem === 'tf-m';
  const fScale = isTf ? 1 / TF_DIV : 1;
  const fUnit = isTf ? 'tf' : 'kN';

  const storiesTopDown = [...result.stories].reverse();
  const n = Math.max(1, storiesTopDown.length);

  const leftX = 68;
  const leftW = 352;
  const rightX = 496;
  const rightW = 334;
  const padT = 66;
  const padB = 46;
  const plotH = height - padT - padB;
  const rowH = plotH / n;

  const maxShear = Math.max(
    ...storiesTopDown.map((s) => Math.max(s.shearX_KN, s.shearY_KN) * fScale),
    1
  );
  const maxDrift = Math.max(
    6.0,
    ...storiesTopDown.map((s) => Math.max(s.driftRatioX, s.driftRatioY) * 1000 * 1.15)
  );

  const leftBars: string[] = [];
  const rightBars: string[] = [];

  storiesTopDown.forEach((s, idx) => {
    const cy = padT + idx * rowH + rowH / 2;
    const bh = Math.min(rowH * 0.32, 13);

    const vx = s.shearX_KN * fScale;
    const vy = s.shearY_KN * fScale;
    const wx = (vx / maxShear) * leftW;
    const wy = (vy / maxShear) * leftW;

    leftBars.push(`
      <text x="${leftX - 8}" y="${(cy + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#334155">${escapeXml(s.label)}</text>
      <rect x="${leftX}" y="${(cy - bh - 1).toFixed(1)}" width="${Math.max(wx, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#2563EB"/>
      <rect x="${leftX}" y="${(cy + 1).toFixed(1)}" width="${Math.max(wy, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#059669"/>
      <text x="${(leftX + Math.max(wx, wy) + 5).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9" fill="#1E293B" font-family="'Consolas','Courier New',monospace">X:${fmt(vx, 1)} / Y:${fmt(vy, 1)}</text>
    `);

    const dx = s.driftRatioX * 1000;
    const dy = s.driftRatioY * 1000;
    const dwx = (dx / maxDrift) * rightW;
    const dwy = (dy / maxDrift) * rightW;
    const colX = s.driftOkX ? '#2563EB' : '#DC2626';
    const colY = s.driftOkY ? '#059669' : '#DC2626';

    rightBars.push(`
      <text x="${rightX - 8}" y="${(cy + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#334155">${escapeXml(s.label)}</text>
      <rect x="${rightX}" y="${(cy - bh - 1).toFixed(1)}" width="${Math.max(dwx, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${colX}"/>
      <rect x="${rightX}" y="${(cy + 1).toFixed(1)}" width="${Math.max(dwy, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${colY}"/>
      <text x="${(rightX + Math.max(dwx, dwy) + 5).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9" font-weight="600" fill="${s.driftOkX && s.driftOkY ? '#047857' : '#DC2626'}" font-family="'Consolas','Courier New',monospace">${fmt(Math.max(dx, dy), 2)}‰</text>
    `);
  });

  const limitX = rightX + (5.0 / maxDrift) * rightW;

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">各樓層反應譜設計剪力（X / Y 向）與層間變位角檢核圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">§3.3 標定係數：γX=${fmt(result.spectrumSummary.scaleFactorX, 3)} / γY=${fmt(result.spectrumSummary.scaleFactorY, 3)} · 基底設計剪力 VX=${fmt(result.spectrumSummary.VdynScaledX_KN * fScale, 1)} / VY=${fmt(result.spectrumSummary.VdynScaledY_KN * fScale, 1)} ${fUnit}</text>

  <text x="${leftX}" y="58" font-size="11" font-weight="700" fill="#0F172A">(a) 樓層設計剪力 (${fUnit})</text>
  <g transform="translate(${leftX + 190}, 49)">
    <rect x="0" y="0" width="10" height="8" rx="1.5" fill="#2563EB"/>
    <text x="14" y="8" font-size="9.5" fill="#334155">X 向</text>
    <rect x="52" y="0" width="10" height="8" rx="1.5" fill="#059669"/>
    <text x="66" y="8" font-size="9.5" fill="#334155">Y 向</text>
  </g>
  <rect x="${leftX}" y="${padT}" width="${leftW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  ${leftBars.join('\n')}
  <text x="${leftX + leftW / 2}" y="${height - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">設計層剪力 (${fUnit})</text>

  <text x="${rightX}" y="58" font-size="11" font-weight="700" fill="#0F172A">(b) 層間變位角檢核 (‰)</text>
  <rect x="${rightX}" y="${padT}" width="${rightW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  <line x1="${limitX.toFixed(1)}" y1="${padT}" x2="${limitX.toFixed(1)}" y2="${padT + plotH}" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="5 3"/>
  <text x="${(limitX + 4).toFixed(1)}" y="${padT + 12}" font-size="9.5" font-weight="700" fill="#DC2626">5.0‰ 上限</text>
  ${rightBars.join('\n')}
  <text x="${rightX + rightW / 2}" y="${height - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">層間變位角 Δ/h (‰)</text>
</svg>`.trim();
}

async function buildFem3DReportCharts(
  model: Model3D,
  result: Fem3DAnalysisResult
): Promise<Fem3DReportCharts> {
  const [isoModeChart, spectrumChart, storyEnvelopeChart] = await Promise.all([
    svgStringToHiResPng(buildFem3DIsometricSvg(model, result), {
      title: '3D 空間構架等角投影與第一主振態變形圖',
      logicalWidth: 860,
      logicalHeight: 430,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildFem3DSpectrumSvg(result), {
      title: '台灣耐震設計反應譜與 3D 結構模態落點圖',
      logicalWidth: 860,
      logicalHeight: 385,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildFem3DStoryEnvelopeSvg(model, result), {
      title: '各樓層反應譜設計剪力與層間變位角檢核圖',
      logicalWidth: 860,
      logicalHeight: 395,
      displayWidth: 560,
      scale: 3,
    }),
  ]);
  return { isoModeChart, spectrumChart, storyEnvelopeChart };
}

function docxTable(
  headers: string[],
  rows: string[][],
  rightCols: number[] = []
): Table {
  const rightSet = new Set(rightCols);
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const borders = { top: border, bottom: border, left: border, right: border };

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map(
          (h, cIdx) =>
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: '1E3A8A', color: 'auto' },
              children: [
                new Paragraph({
                  alignment: rightSet.has(cIdx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  spacing: { before: 50, after: 50 },
                  children: [
                    new TextRun({ text: h, bold: true, size: 17, font: FONT, color: 'FFFFFF' }),
                  ],
                }),
              ],
            })
        ),
      }),
      ...rows.map(
        (r, rIdx) =>
          new TableRow({
            children: r.map(
              (cell, cIdx) =>
                new TableCell({
                  borders,
                  shading: {
                    type: ShadingType.CLEAR,
                    fill: rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF',
                    color: 'auto',
                  },
                  children: [
                    new Paragraph({
                      alignment: rightSet.has(cIdx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      spacing: { before: 40, after: 40 },
                      children: [
                        new TextRun({
                          text: cell,
                          bold: cIdx === 0,
                          size: 17,
                          font: rightSet.has(cIdx) ? MONO : FONT,
                          color: '0F172A',
                        }),
                      ],
                    }),
                  ],
                })
            ),
          })
      ),
    ],
  });
}

function docxImageBlock(asset: HiResImageAsset | null, caption: string): Array<Paragraph | Table> {
  return buildEngineeringFigureFrame(asset, caption, '300 DPI 3D FEM 高解析工程向量圖', 560);
}

function buildFem3DTableData(model: Model3D, result: Fem3DAnalysisResult) {
  const isTf = model.unitSystem === 'tf-m';
  const fScale = isTf ? 1 / TF_DIV : 1;
  const fUnit = isTf ? 'tf' : 'kN';
  const mUnit = isTf ? 'tf·m' : 'kN·m';
  const spec = result.spectrumSummary;

  const modalRows = result.modes.map((m) => [
    `Mode ${m.modeNumber}`,
    fmt(m.periodSec, 4),
    fmt(m.freqHz, 3),
    `${fmt(m.massRatioX, 1)}%`,
    `${fmt(m.massRatioY, 1)}%`,
    `${fmt(m.cumMassRatioX, 1)}%`,
    `${fmt(m.cumMassRatioY, 1)}%`,
    fmt(m.SaDesignG, 4),
    m.dominantType,
  ]);

  const storyRows = [...result.stories].reverse().map((s) => [
    s.label,
    fmt(s.elevationM, 2),
    fmt(s.storyWeightKN * fScale, 1),
    fmt(s.shearX_KN * fScale, 2),
    fmt(s.shearY_KN * fScale, 2),
    fmt(s.dispX_mm, 2),
    fmt(s.dispY_mm, 2),
    `${fmt(s.driftRatioX * 1000, 2)}‰ ${s.driftOkX ? 'OK' : 'NG'}`,
    `${fmt(s.driftRatioY * 1000, 2)}‰ ${s.driftOkY ? 'OK' : 'NG'}`,
  ]);

  const comboForces = [...(result.elementForces.combo_xy ?? [])]
    .sort((a, b) => b.maxMoment - a.maxMoment)
    .slice(0, 12);

  const forceRows = comboForces.map((ef) => [
    ef.elementId,
    ef.role === 'column' ? '柱' : ef.role === 'beam' ? '梁' : '斜撐',
    `${ef.iNodeId} → ${ef.jNodeId}`,
    fmt(ef.length, 2),
    fmt(ef.maxAxial * fScale, 2),
    fmt(ef.maxShear * fScale, 2),
    fmt(ef.maxMoment * fScale, 2),
  ]);

  return { fScale, fUnit, mUnit, spec, modalRows, storyRows, forceRows };
}

export async function exportFem3DWordReport(
  model: Model3D,
  result: Fem3DAnalysisResult,
  projectName?: string
): Promise<void> {
  const title = (projectName || model.title || '3D 空間構架有限元素動力分析計算書').trim();
  const charts = await buildFem3DReportCharts(model, result);
  const { fScale, fUnit, mUnit, spec, modalRows, storyRows, forceRows } =
    buildFem3DTableData(model, result);

  const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
  const driftOk = result.maxDriftRatio <= 0.005;
  const overallOk = result.passes90PctMassRule && driftOk;
  const mode1 = result.modes[0];

  const children: (Paragraph | Table)[] = [
    ...buildEngineeringCoverPage({
      classificationBadge: '3D FEM RESPONSE SPECTRUM REPORT · 3D 空間構架動力計算書',
      documentCode: `FEM3D-${result.totalNodes}N-${result.totalElements}E`,
      projectName: title,
      title,
      subtitle: '3D Finite Element Modal Eigenvalue & Seismic Response Spectrum Analysis Calculation Book',
      designCode: '內政部《建築物耐震設計規範及解說》第三章動力反應譜分析 (§3.3 基底剪力標定 / 90% 有效質量 / 5‰ 變位角)',
      overallStatus: overallOk ? 'PASS' : 'NG',
      dateStr: nowStr,
      kpis: [
        {
          label: '第一基本週期 T1',
          value: mode1 ? `${fmt(mode1.periodSec, 4)} s` : '—',
          subtext: mode1 ? `${mode1.dominantType} · f1 = ${fmt(mode1.freqHz, 2)} Hz` : '',
          tone: 'navy',
        },
        {
          label: '設計動力基底剪力 VX / VY',
          value: `${fmt(spec.VdynScaledX_KN * fScale, 1)} / ${fmt(spec.VdynScaledY_KN * fScale, 1)} ${fUnit}`,
          subtext: `§3.3 標定 γX=${fmt(spec.scaleFactorX, 2)} · γY=${fmt(spec.scaleFactorY, 2)}`,
          tone: 'sky',
        },
        {
          label: '累計有效質量參與比',
          value: `X:${fmt(result.totalCumMassRatioX, 1)}% / Y:${fmt(result.totalCumMassRatioY, 1)}%`,
          subtext: result.passes90PctMassRule ? '✓ 符合規範 ≥ 90%' : '✗ 未達 90% 門檻',
          tone: result.passes90PctMassRule ? 'pass' : 'fail',
        },
        {
          label: '最大層間變位角',
          value: `${fmt(result.maxDriftRatio * 1000, 2)} ‰`,
          subtext: driftOk ? '✓ 符合 ≤ 5.0‰ 限值' : '✗ 超過 5.0‰ 限值',
          tone: driftOk ? 'pass' : 'fail',
        },
      ],
      metadata: [
        { label: '模型規模', value: `${result.totalNodes} 節點 / ${result.totalElements} 桿件（${result.freeDofs} 自由度）` },
        { label: '建築總高／地震總重', value: `${fmt(result.buildingHeightM, 2)} m / ${fmt(result.totalSeismicWeightKN * fScale, 1)} ${fUnit}` },
        { label: '工址與地盤', value: `${spec.locationLabel} · ${spec.soilLabel}` },
        { label: '反應譜參數', value: `SDS = ${fmt(spec.Sds, 3)}, SD1 = ${fmt(spec.Sd1, 3)}, T0 = ${fmt(spec.T0, 3)} s` },
        { label: '模態與方向組合', value: `${model.spectrumConfig.modalCombination} / ${model.spectrumConfig.directionalCombo === '100_30' ? '100% + 30%' : 'SRSS XY'}` },
        { label: '單位制與版本', value: `${model.unitSystem} ｜ v${APP_VERSION}` },
      ],
      chapters: [
        { no: 'CH 01', title: '模型基本參數、耐震條件與 3D 幾何構架圖', detail: '自由度、剛性橫隔版、工址譜參數與第一振態 3D 視圖' },
        { no: 'CH 02', title: '廣義特徵值模態分析與反應譜理論推導', detail: '特徵值方程式、有效質量比與耐震反應譜落點圖' },
        { no: 'CH 03', title: '動力剪力標定、樓層剪力與層間變位角檢核', detail: 'CQC/SRSS 疊加、§3.3 基底剪力標定與 5‰ 變位角圖' },
        { no: 'CH 04', title: '控制桿件設計內力包絡表', detail: '組合工況 (100%X + 30%Y) 軸力、剪力與彎矩極值' },
      ],
      figures: [
        '圖 1：3D 空間構架等角投影與第一主振態變形示意圖',
        '圖 2：台灣耐震設計反應譜與各階模態週期落點圖',
        '圖 3：各樓層設計動力剪力與層間變位角 5‰ 檢核圖',
      ],
    }),

    // Chapter 1
    buildChapterHeading('一、模型基本參數與耐震設計條件摘要'),
    docxTable(
      ['參數項目', '數值 / 設定', '參數項目', '數值 / 設定'],
      [
        ['結構規模', `${result.totalNodes} 節點 / ${result.totalElements} 桿件`, '建築總高 / 總重', `${fmt(result.buildingHeightM, 2)} m / ${fmt(result.totalSeismicWeightKN * fScale, 1)} ${fUnit}`],
        ['分析自由度', `${result.freeDofs} 自由度（縮聚 ${result.masterMassDofs}）`, '剛性橫隔版層數', `${result.activeRigidDiaphragms ?? 0} 層`],
        ['工址震區 / 地盤', `${spec.locationLabel} · ${spec.soilLabel}`, '震譜參數', `SDS=${fmt(spec.Sds, 3)}, SD1=${fmt(spec.Sd1, 3)}, T0=${fmt(spec.T0, 3)}s`],
        ['用途 / 韌性 / αy', `I=${fmt(spec.I, 2)}, R=${fmt(spec.R, 2)}, Ra=${fmt(spec.Ra, 2)}, αy=${fmt(spec.alphaY, 2)}`, '模態 / 方向組合', `${model.spectrumConfig.modalCombination} / ${model.spectrumConfig.directionalCombo === '100_30' ? '100% + 30%' : 'SRSS XY'}`],
        ['01 靜力基底剪力 Vd', `${fmt(spec.VstaticKN * fScale, 2)} ${fUnit}（${spec.controllingStaticLabel}）`, '§3.3 標定係數', `γX = ${fmt(spec.scaleFactorX, 3)} / γY = ${fmt(spec.scaleFactorY, 3)}`],
        ['設計動力基底剪力', `VX = ${fmt(spec.VdynScaledX_KN * fScale, 2)} / VY = ${fmt(spec.VdynScaledY_KN * fScale, 2)} ${fUnit}`, '最大層間變位角', `${fmt(result.maxDriftRatio * 1000, 2)}‰（限值 5.0‰）`],
      ]
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.isoModeChart,
      '圖 1：3D 空間構架等角投影與第一主振態變形示意圖（300 DPI）'
    ),

    // Chapter 2
    buildChapterHeading('二、模態特徵值分析、理論公式與耐震設計反應譜', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 2.1',
      title: '空間構架廣義特徵值問題與有效模態質量參與比',
      codeRef: '耐震規範 §3.2 (≥ 90% 有效質量)',
      eqNo: '(2-1)',
      formula: '\\mathbf{K}\\boldsymbol{\\phi}_{n} = \\omega_{n}^{2}\\mathbf{M}\\boldsymbol{\\phi}_{n}, \\quad T_{n} = \\frac{2\\pi}{\\omega_{n}}, \\quad M_{n}^{*} = \\frac{(\\boldsymbol{\\phi}_{n}^{T}\\mathbf{M}\\boldsymbol{\\iota})^{2}}{\\boldsymbol{\\phi}_{n}^{T}\\mathbf{M}\\boldsymbol{\\phi}_{n}}',
      substitution: `T_{1} = ${mode1 ? fmt(mode1.periodSec, 4) : '0.0000'}\\text{ s}, \\quad \\sum M_{x}^{*} = ${fmt(result.totalCumMassRatioX, 1)}\\%, \\quad \\sum M_{y}^{*} = ${fmt(result.totalCumMassRatioY, 1)}\\%`,
      result: result.passes90PctMassRule
        ? `X 向 (${fmt(result.totalCumMassRatioX, 1)}%) 與 Y 向 (${fmt(result.totalCumMassRatioY, 1)}%) 累計有效質量比均達 90% 規範門檻`
        : `累計有效質量比尚未全數達 90%，建議增加計入振態數`,
      pass: result.passes90PctMassRule,
    }),
    buildSpacerParagraph(90),
    docxTable(
      ['振態', '週期 T (s)', '頻率 f (Hz)', 'Mx%', 'My%', 'ΣMx%', 'ΣMy%', 'Sa,d (g)', '主導行為'],
      modalRows,
      [1, 2, 3, 4, 5, 6, 7]
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.spectrumChart,
      '圖 2：台灣耐震設計反應譜與各階模態週期落點圖（300 DPI）'
    ),

    // Chapter 3
    buildChapterHeading('三、動力基底剪力標定、樓層剪力與層間變位角檢核', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 3.1',
      title: 'CQC 模態組合與耐震規範 §3.3 基底剪力標定係數',
      codeRef: '耐震規範 §3.3 & §2.16 (≤ 5.0‰)',
      eqNo: '(3-1)',
      formula: 'R = \\sqrt{\\sum_{i}\\sum_{j} \\rho_{ij} R_{i} R_{j}}, \\quad \\gamma_{X} = \\max\\!\\left(1.0,\\; \\frac{0.80 V_{d}}{V_{dyn,X}}\\right), \\quad \\theta_{max} = \\frac{\\Delta_{story}}{h_{story}} \\le 0.005',
      substitution: `\\gamma_{X} = ${fmt(spec.scaleFactorX, 3)}, \\quad \\gamma_{Y} = ${fmt(spec.scaleFactorY, 3)}, \\quad V_{X,des} = ${fmt(spec.VdynScaledX_KN * fScale, 2)}\\text{ ${fUnit}}, \\quad V_{Y,des} = ${fmt(spec.VdynScaledY_KN * fScale, 2)}\\text{ ${fUnit}}`,
      result: `最大層間變位角 θ_max = ${fmt(result.maxDriftRatio * 1000, 2)}‰ ${driftOk ? '≤' : '>'} 5.00‰ 規範限值`,
      pass: driftOk,
    }),
    buildSpacerParagraph(90),
    docxTable(
      ['樓層', '高程 (m)', `重量 (${fUnit})`, `剪力 VX (${fUnit})`, `剪力 VY (${fUnit})`, '位移 UX (mm)', '位移 UY (mm)', '變位角 X', '變位角 Y'],
      storyRows,
      [1, 2, 3, 4, 5, 6]
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.storyEnvelopeChart,
      '圖 3：各樓層設計動力剪力（X / Y 向）與層間變位角 5‰ 限值檢核圖（300 DPI）'
    ),

    // Chapter 4
    buildChapterHeading('四、控制桿件設計內力包絡表（組合工況 100%X + 30%Y）', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 4.1',
      title: '雙向地震力正交組合規則',
      codeRef: '耐震規範 §2.17',
      eqNo: '(4-1)',
      formula: model.spectrumConfig.directionalCombo === '100_30'
        ? 'E_{combo} = \\max\\!\\left(|E_{X}| + 0.3|E_{Y}|,\\; 0.3|E_{X}| + |E_{Y}|\\right)'
        : 'E_{combo} = \\sqrt{E_{X}^{2} + E_{Y}^{2}}',
      result: `下方表列依最大彎矩排序之前 ${forceRows.length} 支控制桿件設計內力包絡`,
    }),
    buildSpacerParagraph(80),
    docxTable(
      ['桿件編號', '構件類型', '起訖節點', '長度 (m)', `最大軸力 (${fUnit})`, `最大剪力 (${fUnit})`, `最大彎矩 (${mUnit})`],
      forceRows,
      [3, 4, 5, 6]
    ),
  ];

  const doc = new Document({
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 960, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `3D FEM 空間構架計算書 — ${title}`,
            `${spec.locationLabel} ｜ T1 = ${mode1 ? fmt(mode1.periodSec, 3) : '—'} s`,
          ),
        },
        footers: {
          default: buildEngineeringFooter(`模組 04 3D 有限元素空間構架分析系統 ｜ v${APP_VERSION}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerFileDownload(blob, `${sanitizeFileName(title, '3D構架分析計算書')}.docx`);
}

export async function exportFem3DPdfReport(
  model: Model3D,
  result: Fem3DAnalysisResult,
  projectName?: string
): Promise<void> {
  await EngineeringPdfComposer.waitForFonts();

  const title = (projectName || model.title || '3D 空間構架有限元素動力分析計算書').trim();
  const charts = await buildFem3DReportCharts(model, result);
  const { fScale, fUnit, mUnit, spec, modalRows, storyRows, forceRows } =
    buildFem3DTableData(model, result);

  const composer = new EngineeringPdfComposer({
    docTitle: title,
    headerRightText: '3D FEM 空間構架動力反應譜計算書',
    footerLeftText: '模組 04 3D 有限元素空間構架分析系統（300-DPI 高解析度計算書）',
    appVersion: APP_VERSION,
  });

  composer.drawCoverHeader(
    title,
    `${spec.locationLabel} · ${spec.soilLabel} · ${result.totalNodes} 節點 / ${result.totalElements} 桿件 · 單位制：${model.unitSystem}`,
    [
      {
        label: '第一基本週期 T₁',
        value: result.modes[0] ? `${fmt(result.modes[0].periodSec, 4)} s` : '—',
        sub: result.modes[0] ? `${result.modes[0].dominantType} · f₁=${fmt(result.modes[0].freqHz, 2)} Hz` : '',
        accent: 'navy',
      },
      {
        label: '設計基底剪力 VX / VY',
        value: `${fmt(spec.VdynScaledX_KN * fScale, 1)} / ${fmt(spec.VdynScaledY_KN * fScale, 1)} ${fUnit}`,
        sub: `γX=${fmt(spec.scaleFactorX, 2)} · γY=${fmt(spec.scaleFactorY, 2)}`,
        accent: 'blue',
      },
      {
        label: '累計有效質量比',
        value: `X:${fmt(result.totalCumMassRatioX, 1)}% / Y:${fmt(result.totalCumMassRatioY, 1)}%`,
        sub: result.passes90PctMassRule ? '● 符合規範 ≥ 90%' : '✖ 未達 90% 門檻',
        accent: result.passes90PctMassRule ? 'emerald' : 'rose',
      },
      {
        label: '最大層間變位角',
        value: `${fmt(result.maxDriftRatio * 1000, 2)} ‰`,
        sub: result.maxDriftRatio <= 0.005 ? '● 符合 ≤ 5.0‰ 限值' : '✖ 超過 5.0‰ 限值',
        accent: result.maxDriftRatio <= 0.005 ? 'emerald' : 'rose',
      },
    ],
    '3D FINITE ELEMENT & RESPONSE SPECTRUM ANALYSIS REPORT'
  );

  composer.drawSectionTitle('一、3D 結構幾何與第一主振態變形圖');
  if (charts.isoModeChart) {
    await composer.drawChartImage(
      charts.isoModeChart,
      '圖 1：3D 空間構架等角投影與第一主振態變形示意圖（300 DPI）'
    );
  }

  composer.drawSectionTitle('二、模態特徵值分析與台灣耐震反應譜');
  composer.drawParagraph('表 2-1　各階模態週期、頻率、有效質量參與比與設計譜加速度表', {
    bold: true,
    size: 9.0,
  });
  composer.drawTable(
    ['振態', 'T (s)', 'f (Hz)', 'Mx%', 'My%', 'ΣMx%', 'ΣMy%', 'Sa,d (g)', '主導行為'],
    modalRows,
    {
      alignments: ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'left'] as PdfCellAlign[],
      colWidths: [1.1, 0.95, 0.9, 0.85, 0.85, 0.9, 0.9, 1.0, 1.35],
      monoCols: [1, 2, 3, 4, 5, 6, 7],
      compact: true,
    }
  );
  if (charts.spectrumChart) {
    await composer.drawChartImage(
      charts.spectrumChart,
      '圖 2：台灣耐震設計反應譜與 3D 結構模態週期落點圖（300 DPI）'
    );
  }

  composer.drawSectionTitle('三、各樓層設計動力剪力與層間變位角檢核');
  composer.drawParagraph('表 3-1　各樓層設計動力剪力（含 §3.3 標定）、位移與層間變位角表', {
    bold: true,
    size: 9.0,
  });
  composer.drawTable(
    ['樓層', '高程(m)', `重(${fUnit})`, `VX(${fUnit})`, `VY(${fUnit})`, 'UX(mm)', 'UY(mm)', '變位角X', '變位角Y'],
    storyRows,
    {
      alignments: ['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right'] as PdfCellAlign[],
      colWidths: [0.8, 0.85, 1.0, 1.05, 1.05, 0.9, 0.9, 1.25, 1.25],
      monoCols: [1, 2, 3, 4, 5, 6],
      compact: true,
    }
  );
  if (charts.storyEnvelopeChart) {
    await composer.drawChartImage(
      charts.storyEnvelopeChart,
      '圖 3：各樓層設計動力剪力（X / Y 向）與層間變位角 5‰ 限值檢核圖（300 DPI）'
    );
  }

  composer.drawSectionTitle('四、控制桿件設計內力包絡（Top 12 彎矩主控構件）');
  composer.drawParagraph('表 4-1　組合工況（100%X + 30%Y）主要構件極值內力表', {
    bold: true,
    size: 9.0,
  });
  composer.drawTable(
    ['桿件編號', '類型', '起訖節點', '長度 (m)', `最大軸力 (${fUnit})`, `最大剪力 (${fUnit})`, `最大彎矩 (${mUnit})`],
    forceRows,
    {
      alignments: ['left', 'center', 'center', 'right', 'right', 'right', 'right'] as PdfCellAlign[],
      colWidths: [1.1, 0.75, 1.3, 0.85, 1.25, 1.25, 1.3],
      monoCols: [3, 4, 5, 6],
      compact: true,
    }
  );

  if (result.warnings.length > 0) {
    composer.drawCallout('分析檢核注意事項', result.warnings, 'warning');
  }

  composer.save(`${sanitizeFileName(title, '3D構架分析計算書')}.pdf`);
}
