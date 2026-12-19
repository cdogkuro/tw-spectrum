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
  DeepBeamResult,
  ShearWallSystemResult,
} from '../engine/shearWallDeepBeamSolver';
import type { ShearWallDeepBeamModel } from '../types/shearwall';

const FONT = 'Microsoft JhengHei';
const MONO = 'Consolas';

function fmt(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '0';
  return Math.abs(val) < 1e-10 ? (0).toFixed(digits) : val.toFixed(digits);
}

function fmtSigned(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '0';
  const clean = Math.abs(val) < 1e-10 ? 0 : val;
  return `${clean >= 0 ? '+' : ''}${clean.toFixed(digits)}`;
}

interface ShearWallReportCharts {
  wallPlanChart: HiResImageAsset | null;
  wallForceChart: HiResImageAsset | null;
  beamDeflectionChart: HiResImageAsset | null;
  beamStmChart: HiResImageAsset | null;
}

/**
 * 圖 1：剪力牆平面配置、剛心 CR、質心 CM 與偏心扭矩圖
 */
function buildShearWallPlanSvg(
  model: ShearWallDeepBeamModel,
  wallResult: ShearWallSystemResult
): string {
  const width = 860;
  const height = 420;
  const planW = Math.max(model.wallState.planWidthX, 1);
  const planH = Math.max(model.wallState.planDepthY, 1);

  const padL = 62;
  const padR = 232;
  const padT = 62;
  const padB = 42;
  const drawW = width - padL - padR;
  const drawH = height - padT - padB;

  const scale = Math.min(drawW / planW, drawH / planH) * 0.92;
  const originX = padL + (drawW - planW * scale) / 2;
  const originY = padT + (drawH - planH * scale) / 2 + planH * scale; // y=0 at bottom

  const sx = (x: number) => originX + x * scale;
  const sy = (y: number) => originY - y * scale;

  // Grid lines
  const grid: string[] = [];
  const xStep = planW > 18 ? 4 : 2;
  const yStep = planH > 14 ? 4 : 2;
  for (let x = 0; x <= planW + 1e-6; x += xStep) {
    const px = sx(x);
    grid.push(
      `<line x1="${px.toFixed(1)}" y1="${sy(0).toFixed(1)}" x2="${px.toFixed(1)}" y2="${sy(planH).toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`
    );
    grid.push(
      `<text x="${px.toFixed(1)}" y="${(sy(0) + 15).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#64748B" font-family="'Consolas','Courier New',monospace">${fmt(x, 0)}m</text>`
    );
  }
  for (let y = 0; y <= planH + 1e-6; y += yStep) {
    const py = sy(y);
    grid.push(
      `<line x1="${sx(0).toFixed(1)}" y1="${py.toFixed(1)}" x2="${sx(planW).toFixed(1)}" y2="${py.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`
    );
    grid.push(
      `<text x="${(sx(0) - 8).toFixed(1)}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#64748B" font-family="'Consolas','Courier New',monospace">${fmt(y, 0)}m</text>`
    );
  }

  // Walls
  const wallElems = wallResult.walls.map((w) => {
    const isX = w.orientation === 'X';
    const wPx = isX ? Math.max(w.length * scale, 10) : Math.max(w.thickness * scale, 7);
    const hPx = isX ? Math.max(w.thickness * scale, 7) : Math.max(w.length * scale, 10);
    const cx = sx(w.x);
    const cy = sy(w.y);
    const fill = isX ? '#2563EB' : '#059669';
    const labelX = isX ? cx : cx + wPx / 2 + 6;
    const labelY = isX ? cy - hPx / 2 - 5 : cy + 3;
    const anchor = isX ? 'middle' : 'start';
    return `
      <rect x="${(cx - wPx / 2).toFixed(1)}" y="${(cy - hPx / 2).toFixed(1)}" width="${wPx.toFixed(1)}" height="${hPx.toFixed(1)}" rx="2" fill="${fill}" stroke="#0F172A" stroke-width="0.9"/>
      <text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${anchor}" font-size="9.5" font-weight="700" fill="#0F172A">${escapeXml(w.label)} (${fmtSigned(w.vTotal, 1)})</text>
    `;
  });

  const crX = sx(wallResult.xR);
  const crY = sy(wallResult.yR);
  const cmX = sx(model.wallState.loadX);
  const cmY = sy(model.wallState.loadY);

  const infoX = width - 216;
  const infoLines = [
    `剛心 CR：(${fmt(wallResult.xR, 2)}, ${fmt(wallResult.yR, 2)}) m`,
    `質心 CM：(${fmt(model.wallState.loadX, 2)}, ${fmt(model.wallState.loadY, 2)}) m`,
    `偏心距 ex：${fmtSigned(wallResult.ex, 3)} m`,
    `偏心距 ey：${fmtSigned(wallResult.ey, 3)} m`,
    `作用力 Vx / Vy：${fmt(model.wallState.Vx, 1)} / ${fmt(model.wallState.Vy, 1)} ${wallResult.forceUnit}`,
    `自然扭矩 T_nat：${fmtSigned(wallResult.T_natural, 1)} ${wallResult.momentUnit}`,
    `意外扭矩 T_acc：${fmtSigned(wallResult.T_accidental, 1)} ${wallResult.momentUnit}`,
    `總扭矩 T_tot：${fmtSigned(wallResult.T_total, 1)} ${wallResult.momentUnit}`,
    `剛心平移 uR / vR：${fmtSigned(wallResult.uR_mm, 2)} / ${fmtSigned(wallResult.vR_mm, 2)} mm`,
    `樓板轉角 θz：${fmtSigned(wallResult.thetaZ_mrad, 3)} mrad`,
    `平衡檢核：${wallResult.equilibrium.passed ? '● 通過' : '✖ 誤差警告'}`,
  ];

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">剛性樓板剪力牆平面配置、剛心 CR 與質心 CM 偏心圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">樓層平面 ${fmt(planW, 1)} m × ${fmt(planH, 1)} m · 共 ${wallResult.walls.length} 片剪力牆 · 標籤括號為各牆總分配剪力 (${wallResult.forceUnit})</text>

  <!-- Floor Slab Rectangle -->
  <rect x="${sx(0).toFixed(1)}" y="${sy(planH).toFixed(1)}" width="${(planW * scale).toFixed(1)}" height="${(planH * scale).toFixed(1)}" fill="#F8FAFC" stroke="#334155" stroke-width="1.6"/>
  ${grid.join('\n')}
  ${wallElems.join('\n')}

  <!-- Eccentricity Line -->
  <line x1="${crX.toFixed(1)}" y1="${crY.toFixed(1)}" x2="${cmX.toFixed(1)}" y2="${cmY.toFixed(1)}" stroke="#D97706" stroke-width="1.8" stroke-dasharray="4 3"/>

  <!-- CR marker -->
  <circle cx="${crX.toFixed(1)}" cy="${crY.toFixed(1)}" r="6" fill="#FFFFFF" stroke="#059669" stroke-width="2.2"/>
  <line x1="${(crX - 9).toFixed(1)}" y1="${crY.toFixed(1)}" x2="${(crX + 9).toFixed(1)}" y2="${crY.toFixed(1)}" stroke="#059669" stroke-width="1.8"/>
  <line x1="${crX.toFixed(1)}" y1="${(crY - 9).toFixed(1)}" x2="${crX.toFixed(1)}" y2="${(crY + 9).toFixed(1)}" stroke="#059669" stroke-width="1.8"/>
  <text x="${(crX + 10).toFixed(1)}" y="${(crY - 8).toFixed(1)}" font-size="10" font-weight="700" fill="#047857">CR</text>

  <!-- CM marker -->
  <circle cx="${cmX.toFixed(1)}" cy="${cmY.toFixed(1)}" r="5.5" fill="#DC2626" stroke="#FFFFFF" stroke-width="1.5"/>
  <text x="${(cmX + 9).toFixed(1)}" y="${(cmY + 13).toFixed(1)}" font-size="10" font-weight="700" fill="#DC2626">CM</text>

  <!-- Right Info Card -->
  <rect x="${infoX}" y="54" width="198" height="${height - 70}" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  <text x="${infoX + 12}" y="74" font-size="11" font-weight="700" fill="#0F172A">剛心 / 扭矩核心參數</text>
  <line x1="${infoX + 12}" y1="82" x2="${infoX + 186}" y2="82" stroke="#CBD5E1" stroke-width="1"/>
  ${infoLines
    .map(
      (line, idx) =>
        `<text x="${infoX + 12}" y="${101 + idx * 21.5}" font-size="9.6" fill="#1E293B">${escapeXml(line)}</text>`
    )
    .join('\n')}
  <rect x="${infoX + 12}" y="${height - 42}" width="10" height="8" rx="1.5" fill="#2563EB"/>
  <text x="${infoX + 26}" y="${height - 34}" font-size="9.2" fill="#334155">X 向剪力牆</text>
  <rect x="${infoX + 102}" y="${height - 42}" width="10" height="8" rx="1.5" fill="#059669"/>
  <text x="${infoX + 116}" y="${height - 34}" font-size="9.2" fill="#334155">Y 向剪力牆</text>
</svg>`.trim();
}

/**
 * 圖 2：各剪力牆直接剪力 vs 扭轉剪力與平均剪應力分布圖
 */
function buildShearWallDistributionSvg(wallResult: ShearWallSystemResult): string {
  const width = 860;
  const height = 385;
  const walls = wallResult.walls;
  const n = Math.max(1, walls.length);

  const leftX = 76;
  const leftW = 345;
  const rightX = 502;
  const rightW = 328;
  const padT = 64;
  const padB = 44;
  const plotH = height - padT - padB;
  const rowH = plotH / n;

  const maxV = Math.max(
    ...walls.map((w) => Math.max(Math.abs(w.vDirect), Math.abs(w.vTorsion), Math.abs(w.vTotal))),
    1
  );
  const maxTau = Math.max(...walls.map((w) => w.avgShearStressMPa), 1.0) * 1.15;

  const leftRows: string[] = [];
  const rightRows: string[] = [];

  walls.forEach((w, idx) => {
    const cy = padT + idx * rowH + rowH / 2;
    const bh = Math.min(rowH * 0.26, 11);

    const wDir = (Math.abs(w.vDirect) / maxV) * leftW;
    const wTor = (Math.abs(w.vTorsion) / maxV) * leftW;
    const wTot = (Math.abs(w.vTotal) / maxV) * leftW;

    leftRows.push(`
      <text x="${leftX - 8}" y="${(cy + 3.5).toFixed(1)}" text-anchor="end" font-size="10" font-weight="700" fill="#334155">${escapeXml(w.label)} (${w.orientation})</text>
      <rect x="${leftX}" y="${(cy - bh * 1.4).toFixed(1)}" width="${Math.max(wDir, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#60A5FA"/>
      <rect x="${leftX}" y="${(cy - bh * 0.3).toFixed(1)}" width="${Math.max(wTor, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#F59E0B"/>
      <rect x="${leftX}" y="${(cy + bh * 0.8).toFixed(1)}" width="${Math.max(wTot, 1).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#1E3A8A"/>
      <text x="${(leftX + wTot + 5).toFixed(1)}" y="${(cy + bh * 1.55).toFixed(1)}" font-size="9" font-weight="700" fill="#1E3A8A" font-family="'Consolas','Courier New',monospace">${fmtSigned(w.vTotal, 1)}</text>
    `);

    const tauW = (w.avgShearStressMPa / maxTau) * rightW;
    const dBarH = Math.min(rowH * 0.48, 16);
    const tauCol = w.avgShearStressMPa > 2.5 ? '#DC2626' : w.avgShearStressMPa > 1.5 ? '#D97706' : '#059669';

    rightRows.push(`
      <text x="${rightX - 8}" y="${(cy + 3.5).toFixed(1)}" text-anchor="end" font-size="10" font-weight="700" fill="#334155">${escapeXml(w.label)}</text>
      <rect x="${rightX}" y="${(cy - dBarH / 2).toFixed(1)}" width="${Math.max(tauW, 1).toFixed(1)}" height="${dBarH.toFixed(1)}" rx="3" fill="${tauCol}"/>
      <text x="${(rightX + tauW + 5).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="700" fill="${tauCol}" font-family="'Consolas','Courier New',monospace">${fmt(w.avgShearStressMPa, 2)} MPa (${fmt(w.driftRatio * 1000, 2)}‰)</text>
    `);
  });

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">各剪力牆剪力分配組成（直接 / 扭轉 / 總和）與平均剪應力檢核圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">最大層間變位角：${fmt(wallResult.maxDriftRatio * 1000, 2)}‰ · 抗扭剛度 JR = ${fmt(wallResult.JR, 0)} ${wallResult.momentUnit}/rad</text>

  <text x="${leftX}" y="57" font-size="11" font-weight="700" fill="#0F172A">(a) 剪力分配絕對值 (${wallResult.forceUnit})</text>
  <g transform="translate(${leftX + 148}, 48)">
    <rect x="0" y="0" width="9" height="8" rx="1.5" fill="#60A5FA"/>
    <text x="13" y="8" font-size="9" fill="#334155">直接</text>
    <rect x="44" y="0" width="9" height="8" rx="1.5" fill="#F59E0B"/>
    <text x="57" y="8" font-size="9" fill="#334155">扭轉</text>
    <rect x="88" y="0" width="9" height="8" rx="1.5" fill="#1E3A8A"/>
    <text x="101" y="8" font-size="9" fill="#334155">總剪力</text>
  </g>
  <rect x="${leftX}" y="${padT}" width="${leftW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  ${leftRows.join('\n')}
  <text x="${leftX + leftW / 2}" y="${height - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">分配剪力 |V| (${wallResult.forceUnit})</text>

  <text x="${rightX}" y="57" font-size="11" font-weight="700" fill="#0F172A">(b) 平均剪應力 τ (MPa) 與變位角</text>
  <rect x="${rightX}" y="${padT}" width="${rightW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  ${rightRows.join('\n')}
  <text x="${rightX + rightW / 2}" y="${height - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">平均剪應力 τ = |V| / (tw·Lw) (MPa)</text>
</svg>`.trim();
}

/**
 * 圖 3：深樑 Timoshenko（含剪力變形）vs Euler-Bernoulli 撓度曲線圖
 */
function buildDeepBeamDeflectionSvg(
  model: ShearWallDeepBeamModel,
  beamResult: DeepBeamResult
): string {
  const width = 860;
  const height = 380;
  const padL = 70;
  const padR = 32;
  const padT = 62;
  const padB = 52;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const L = Math.max(model.beamState.spanL, 0.5);
  const profile = beamResult.profile;
  const maxDefl = Math.max(
    ...profile.map((p) => Math.max(p.yTotalMm, p.yBendingMm, p.yShearMm)),
    0.05
  ) * 1.15;

  const xOf = (x: number) => padL + (x / L) * plotW;
  // Downward deflection plotted downward from top zero axis
  const yOf = (mm: number) => padT + (mm / maxDefl) * plotH;

  const grid: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const val = (maxDefl * i) / 4;
    const y = yOf(val);
    grid.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${i === 0 ? '#334155' : '#E2E8F0'}" stroke-width="${i === 0 ? 1.5 : 1}"/>`
    );
    grid.push(
      `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#475569" font-family="'Consolas','Courier New',monospace">${fmt(val, 2)}</text>`
    );
  }
  for (let i = 0; i <= 6; i++) {
    const xVal = (L * i) / 6;
    const px = xOf(xVal);
    grid.push(
      `<line x1="${px.toFixed(1)}" y1="${padT}" x2="${px.toFixed(1)}" y2="${padT + plotH}" stroke="#F1F5F9" stroke-width="1"/>`
    );
    grid.push(
      `<text x="${px.toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle" font-size="10" fill="#475569" font-family="'Consolas','Courier New',monospace">${fmt(xVal, 2)}m</text>`
    );
  }

  const bendPts = profile.map((p) => `${xOf(p.x).toFixed(1)},${yOf(p.yBendingMm).toFixed(1)}`).join(' ');
  const shearPts = profile.map((p) => `${xOf(p.x).toFixed(1)},${yOf(p.yShearMm).toFixed(1)}`).join(' ');
  const totalPts = profile.map((p) => `${xOf(p.x).toFixed(1)},${yOf(p.yTotalMm).toFixed(1)}`).join(' ');
  const totalArea = [
    `${xOf(0).toFixed(1)},${yOf(0).toFixed(1)}`,
    ...profile.map((p) => `${xOf(p.x).toFixed(1)},${yOf(p.yTotalMm).toFixed(1)}`),
    `${xOf(L).toFixed(1)},${yOf(0).toFixed(1)}`,
  ].join(' ');

  const cx = xOf(beamResult.criticalX);
  const cy = yOf(beamResult.deltaTotalMm);

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">深樑 Timoshenko（含剪力變形）與 Euler-Bernoulli 撓度比較曲線</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">L=${fmt(L, 2)}m · h=${fmt(model.beamState.depthH, 2)}m · L/h=${fmt(beamResult.spanToDepthRatio, 2)} · 剪力變形佔比=${fmt(beamResult.shearDeflectionPct, 1)}% · Timoshenko 放大倍率=${fmt(beamResult.timoshenkoAmplification, 2)}×</text>

  <g transform="translate(${width - 375}, 15)">
    <line x1="0" y1="6" x2="20" y2="6" stroke="#2563EB" stroke-width="2.6"/>
    <text x="25" y="10" font-size="9.5" font-weight="700" fill="#1D4ED8">Timoshenko 總撓度</text>
    <line x1="138" y1="6" x2="158" y2="6" stroke="#64748B" stroke-width="2" stroke-dasharray="5 3"/>
    <text x="163" y="10" font-size="9.5" fill="#475569">純彎曲 δb</text>
    <line x1="234" y1="6" x2="254" y2="6" stroke="#D97706" stroke-width="2" stroke-dasharray="3 3"/>
    <text x="259" y="10" font-size="9.5" fill="#B45309">剪力撓度 δs</text>
  </g>

  ${grid.join('\n')}
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <polygon points="${totalArea}" fill="#2563EB" fill-opacity="0.10"/>
  <polyline points="${bendPts}" fill="none" stroke="#64748B" stroke-width="2" stroke-dasharray="6 4"/>
  <polyline points="${shearPts}" fill="none" stroke="#D97706" stroke-width="2" stroke-dasharray="3 3"/>
  <polyline points="${totalPts}" fill="none" stroke="#2563EB" stroke-width="2.8"/>

  <line x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#DC2626" stroke-width="1.2" stroke-dasharray="3 2"/>
  <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.8" fill="#DC2626" stroke="#FFFFFF" stroke-width="1.5"/>
  <text x="${Math.min(cx + 8, width - 230).toFixed(1)}" y="${Math.max(cy - 8, padT + 18).toFixed(1)}" font-size="10" font-weight="700" fill="#DC2626">δ_max = ${fmt(beamResult.deltaTotalMm, 3)} mm（彎曲 ${fmt(beamResult.deltaBendingMm, 3)} + 剪力 ${fmt(beamResult.deltaShearMm, 3)}）</text>

  <text x="${padL + plotW / 2}" y="${height - 12}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">樑跨度位置 x (m)</text>
  <text x="18" y="${padT + plotH / 2}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155" transform="rotate(-90 18 ${padT + plotH / 2})">向下撓度 δ (mm)</text>
</svg>`.trim();
}

/**
 * 圖 4：ACI 318 深樑壓拉桿模式（STM）幾何桁架與檢核示意圖
 */
function buildDeepBeamStmSvg(
  model: ShearWallDeepBeamModel,
  beamResult: DeepBeamResult
): string {
  const width = 860;
  const height = 400;
  const bs = model.beamState;
  const stm = beamResult.stm;

  const padL = 70;
  const padR = 236;
  const padT = 82;
  const padB = 64;
  const drawW = width - padL - padR;
  const drawH = height - padT - padB;

  const L = Math.max(bs.spanL, 0.5);
  const H = Math.max(bs.depthH, 0.3);
  const scale = Math.min(drawW / (L + bs.bearingWidth), drawH / H) * 0.94;

  const beamW = L * scale;
  const beamH = H * scale;
  const leftX = padL + (drawW - beamW) / 2;
  const topY = padT + (drawH - beamH) / 2;
  const botY = topY + beamH;

  const xPos = (x: number) => leftX + x * scale;
  const yTie = botY - bs.bottomCover * scale;
  const yTopNode = topY + bs.topCover * scale;
  const lbPx = Math.max(bs.bearingWidth * scale, 16);

  // Truss nodes according to loadType
  const leftSupX = xPos(0);
  const rightSupX = xPos(L);
  const topLeftX = xPos(stm.aLeft);
  const topRightX = xPos(L - stm.aRight);
  const isSingleNode = Math.abs(topRightX - topLeftX) < 3;

  const trussElements = isSingleNode
    ? `
      <!-- Struts -->
      <line x1="${leftSupX.toFixed(1)}" y1="${yTie.toFixed(1)}" x2="${topLeftX.toFixed(1)}" y2="${yTopNode.toFixed(1)}" stroke="#2563EB" stroke-width="4" stroke-dasharray="10 4"/>
      <line x1="${rightSupX.toFixed(1)}" y1="${yTie.toFixed(1)}" x2="${topLeftX.toFixed(1)}" y2="${yTopNode.toFixed(1)}" stroke="#2563EB" stroke-width="4" stroke-dasharray="10 4"/>
      <!-- Load Arrow -->
      <line x1="${topLeftX.toFixed(1)}" y1="${(topY - 34).toFixed(1)}" x2="${topLeftX.toFixed(1)}" y2="${(topY - 4).toFixed(1)}" stroke="#DC2626" stroke-width="2.6"/>
      <polygon points="${topLeftX.toFixed(1)},${(topY - 1).toFixed(1)} ${(topLeftX - 6).toFixed(1)},${(topY - 11).toFixed(1)} ${(topLeftX + 6).toFixed(1)},${(topY - 11).toFixed(1)}" fill="#DC2626"/>
      <text x="${topLeftX.toFixed(1)}" y="${(topY - 38).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#DC2626">P = ${fmt(bs.pointLoadP, 1)} ${beamResult.forceUnit}</text>
      <circle cx="${topLeftX.toFixed(1)}" cy="${yTopNode.toFixed(1)}" r="5" fill="#1D4ED8"/>
    `
    : `
      <!-- Struts & Top Chord -->
      <line x1="${leftSupX.toFixed(1)}" y1="${yTie.toFixed(1)}" x2="${topLeftX.toFixed(1)}" y2="${yTopNode.toFixed(1)}" stroke="#2563EB" stroke-width="4" stroke-dasharray="10 4"/>
      <line x1="${rightSupX.toFixed(1)}" y1="${yTie.toFixed(1)}" x2="${topRightX.toFixed(1)}" y2="${yTopNode.toFixed(1)}" stroke="#2563EB" stroke-width="4" stroke-dasharray="10 4"/>
      <line x1="${topLeftX.toFixed(1)}" y1="${yTopNode.toFixed(1)}" x2="${topRightX.toFixed(1)}" y2="${yTopNode.toFixed(1)}" stroke="#1D4ED8" stroke-width="3.6" stroke-dasharray="8 4"/>
      <text x="${((topLeftX + topRightX) / 2).toFixed(1)}" y="${(yTopNode - 7).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1D4ED8">頂壓桿 C = ${fmt(stm.Ftop, 1)} ${beamResult.forceUnit}</text>
      <!-- Load Arrows -->
      <line x1="${topLeftX.toFixed(1)}" y1="${(topY - 30).toFixed(1)}" x2="${topLeftX.toFixed(1)}" y2="${(topY - 4).toFixed(1)}" stroke="#DC2626" stroke-width="2.4"/>
      <polygon points="${topLeftX.toFixed(1)},${(topY - 1).toFixed(1)} ${(topLeftX - 5.5).toFixed(1)},${(topY - 10).toFixed(1)} ${(topLeftX + 5.5).toFixed(1)},${(topY - 10).toFixed(1)}" fill="#DC2626"/>
      <line x1="${topRightX.toFixed(1)}" y1="${(topY - 30).toFixed(1)}" x2="${topRightX.toFixed(1)}" y2="${(topY - 4).toFixed(1)}" stroke="#DC2626" stroke-width="2.4"/>
      <polygon points="${topRightX.toFixed(1)},${(topY - 1).toFixed(1)} ${(topRightX - 5.5).toFixed(1)},${(topY - 10).toFixed(1)} ${(topRightX + 5.5).toFixed(1)},${(topY - 10).toFixed(1)}" fill="#DC2626"/>
      <text x="${((topLeftX + topRightX) / 2).toFixed(1)}" y="${(topY - 34).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#DC2626">${bs.loadType === 'udl' ? `均佈載重 w = ${fmt(bs.udlW, 1)} ${beamResult.udlUnit}` : `雙點對稱載重 P = ${fmt(bs.pointLoadP, 1)} ${beamResult.forceUnit} × 2`}</text>
      <circle cx="${topLeftX.toFixed(1)}" cy="${yTopNode.toFixed(1)}" r="4.8" fill="#1D4ED8"/>
      <circle cx="${topRightX.toFixed(1)}" cy="${yTopNode.toFixed(1)}" r="4.8" fill="#1D4ED8"/>
    `;

  const infoX = width - 218;
  const checkItems = [
    { label: `壓桿傾角 θmin=${fmt(stm.minThetaDeg, 1)}° (≥25°)`, ok: stm.angleOk },
    { label: `斜壓桿檢核 DCR=${fmt(stm.strutDCR, 2)}`, ok: stm.strutOk },
    { label: `CCT 支承承壓 DCR=${fmt(stm.bearingDCR, 2)}`, ok: stm.bearingOk },
    { label: `剪力上限檢核 DCR=${fmt(stm.shearLimitDCR, 2)}`, ok: stm.shearLimitOk },
  ];

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">ACI 318 深樑壓拉桿模式（Strut-and-Tie Model）受力與檢核圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">斷面 bw×h = ${fmt(bs.widthB, 2)}×${fmt(bs.depthH, 2)} m · f'c=${fmt(bs.fcMPa, 1)} MPa · fy=${fmt(bs.fyMPa, 0)} MPa · 內力臂 z=${fmt(stm.leverArmZ, 3)} m</text>

  <!-- Concrete Deep Beam Outline -->
  <rect x="${(leftSupX - lbPx / 2).toFixed(1)}" y="${topY.toFixed(1)}" width="${(beamW + lbPx).toFixed(1)}" height="${beamH.toFixed(1)}" fill="#F1F5F9" stroke="#334155" stroke-width="1.8"/>

  <!-- Bearing Plates -->
  <rect x="${(leftSupX - lbPx / 2).toFixed(1)}" y="${botY.toFixed(1)}" width="${lbPx.toFixed(1)}" height="9" fill="#475569"/>
  <rect x="${(rightSupX - lbPx / 2).toFixed(1)}" y="${botY.toFixed(1)}" width="${lbPx.toFixed(1)}" height="9" fill="#475569"/>
  <text x="${leftSupX.toFixed(1)}" y="${(botY + 25).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">RA=${fmt(beamResult.RA, 1)}</text>
  <text x="${rightSupX.toFixed(1)}" y="${(botY + 25).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">RB=${fmt(beamResult.RB, 1)}</text>

  <!-- Tension Tie -->
  <line x1="${leftSupX.toFixed(1)}" y1="${yTie.toFixed(1)}" x2="${rightSupX.toFixed(1)}" y2="${yTie.toFixed(1)}" stroke="#DC2626" stroke-width="3.6"/>
  <circle cx="${leftSupX.toFixed(1)}" cy="${yTie.toFixed(1)}" r="4.8" fill="#DC2626"/>
  <circle cx="${rightSupX.toFixed(1)}" cy="${yTie.toFixed(1)}" r="4.8" fill="#DC2626"/>
  <text x="${((leftSupX + rightSupX) / 2).toFixed(1)}" y="${(yTie - 7).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#B91C1C">底部拉桿 Ft = ${fmt(stm.Ft, 1)} ${beamResult.forceUnit}（As,req = ${fmt(stm.AsReqCm2, 1)} cm² ≈ ${stm.suggestedD25Count}-D25）</text>

  ${trussElements}

  <!-- Strut force annotations -->
  <text x="${((leftSupX + topLeftX) / 2 - 8).toFixed(1)}" y="${((yTie + yTopNode) / 2).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="700" fill="#1D4ED8">FsL=${fmt(stm.FsLeft, 1)}</text>
  <text x="${((leftSupX + topLeftX) / 2 - 8).toFixed(1)}" y="${((yTie + yTopNode) / 2 + 13).toFixed(1)}" text-anchor="end" font-size="9" fill="#475569">θL=${fmt(stm.thetaLeftDeg, 1)}°</text>
  <text x="${((rightSupX + topRightX) / 2 + 8).toFixed(1)}" y="${((yTie + yTopNode) / 2).toFixed(1)}" text-anchor="start" font-size="9.5" font-weight="700" fill="#1D4ED8">FsR=${fmt(stm.FsRight, 1)}</text>
  <text x="${((rightSupX + topRightX) / 2 + 8).toFixed(1)}" y="${((yTie + yTopNode) / 2 + 13).toFixed(1)}" text-anchor="start" font-size="9" fill="#475569">θR=${fmt(stm.thetaRightDeg, 1)}°</text>

  <!-- Right STM Summary Card -->
  <rect x="${infoX}" y="54" width="200" height="${height - 70}" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  <text x="${infoX + 12}" y="75" font-size="11" font-weight="700" fill="#0F172A">ACI 318 STM 檢核結果</text>
  <line x1="${infoX + 12}" y1="83" x2="${infoX + 188}" y2="83" stroke="#CBD5E1" stroke-width="1"/>
  ${checkItems
    .map(
      (item, idx) => `
      <rect x="${infoX + 12}" y="${95 + idx * 36}" width="176" height="28" rx="4" fill="${item.ok ? '#ECFDF5' : '#FEF2F2'}" stroke="${item.ok ? '#10B981' : '#EF4444'}" stroke-width="1"/>
      <text x="${infoX + 19}" y="${113 + idx * 36}" font-size="9.4" font-weight="700" fill="${item.ok ? '#047857' : '#B91C1C'}">${item.ok ? '● OK' : '✖ NG'} · ${escapeXml(item.label)}</text>
    `
    )
    .join('\n')}
  <text x="${infoX + 12}" y="258" font-size="9.6" fill="#334155">需求主筋：${fmt(stm.AsReqCm2, 2)} cm²</text>
  <text x="${infoX + 12}" y="278" font-size="9.6" fill="#334155">建議配筋：${stm.suggestedD25Count} 支 D25 (#8)</text>
  <text x="${infoX + 12}" y="298" font-size="9.6" fill="#334155">雙向最小腹筋：${fmt(stm.minWebSteelCm2PerM, 2)} cm²/m</text>
  <text x="${infoX + 12}" y="318" font-size="9.6" fill="#334155">腹筋最大間距：≤ ${fmt(stm.maxWebSpacingMm, 0)} mm</text>
  <text x="${infoX + 12}" y="346" font-size="9.2" font-weight="700" fill="#1D4ED8">藍虛線=斜壓桿 · 紅實線=主拉桿</text>
</svg>`.trim();
}

async function buildShearWallReportCharts(
  model: ShearWallDeepBeamModel,
  wallResult: ShearWallSystemResult,
  beamResult: DeepBeamResult
): Promise<ShearWallReportCharts> {
  const [wallPlanChart, wallForceChart, beamDeflectionChart, beamStmChart] = await Promise.all([
    svgStringToHiResPng(buildShearWallPlanSvg(model, wallResult), {
      title: '剛性樓板剪力牆平面配置與剛心偏心圖',
      logicalWidth: 860,
      logicalHeight: 420,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildShearWallDistributionSvg(wallResult), {
      title: '各剪力牆剪力分配組成與平均剪應力檢核圖',
      logicalWidth: 860,
      logicalHeight: 385,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildDeepBeamDeflectionSvg(model, beamResult), {
      title: '深樑 Timoshenko 與 Euler-Bernoulli 撓度比較曲線',
      logicalWidth: 860,
      logicalHeight: 380,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildDeepBeamStmSvg(model, beamResult), {
      title: 'ACI 318 深樑壓拉桿模式（STM）受力與檢核圖',
      logicalWidth: 860,
      logicalHeight: 400,
      displayWidth: 560,
      scale: 3,
    }),
  ]);
  return { wallPlanChart, wallForceChart, beamDeflectionChart, beamStmChart };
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
                  spacing: { before: 48, after: 48 },
                  children: [
                    new TextRun({ text: h, bold: true, size: 16, font: FONT, color: 'FFFFFF' }),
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
                          size: 16,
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
  return buildEngineeringFigureFrame(asset, caption, '300 DPI 剪力牆與深樑高解析工程向量圖', 560);
}

function buildShearWallTableRows(wallResult: ShearWallSystemResult, beamResult: DeepBeamResult) {
  const wallRows = wallResult.walls.map((w) => [
    w.label,
    w.orientation,
    `${fmt(w.length, 2)}×${fmt(w.thickness, 2)}×${fmt(w.height, 2)}`,
    fmt(w.stiffnessK, 0),
    fmtSigned(w.vDirect, 2),
    fmtSigned(w.vTorsion, 2),
    fmtSigned(w.vTotal, 2),
    fmt(w.baseMoment, 1),
    fmt(w.avgShearStressMPa, 2),
    `${fmt(w.driftRatio * 1000, 2)}‰`,
  ]);

  const stm = beamResult.stm;
  const stmRows = [
    ['壓桿最小傾角 θ_min', `${fmt(stm.minThetaDeg, 2)}°`, '≥ 25.0°', stm.angleOk ? '● OK' : '✖ NG'],
    ['控制斜壓桿軸力 Fs,max / φFn', `${fmt(stm.FsMax, 2)} / ${fmt(stm.phiFnStrut, 2)} ${beamResult.forceUnit}`, `DCR = ${fmt(stm.strutDCR, 3)} ≤ 1.0`, stm.strutOk ? '● OK' : '✖ NG'],
    ['CCT 支承節點承壓檢核', `R_max = ${fmt(Math.max(beamResult.RA, beamResult.RB), 2)} / φFn = ${fmt(stm.phiFnBearing, 2)} ${beamResult.forceUnit}`, `DCR = ${fmt(stm.bearingDCR, 3)} ≤ 1.0`, stm.bearingOk ? '● OK' : '✖ NG'],
    ['深樑斷面剪力上限（ACI §9.9.2.1）', `V_max = ${fmt(beamResult.Vmax, 2)} / φVn = ${fmt(stm.phiVnMax, 2)} ${beamResult.forceUnit}`, `DCR = ${fmt(stm.shearLimitDCR, 3)} ≤ 1.0`, stm.shearLimitOk ? '● OK' : '✖ NG'],
    ['底部主拉桿配筋（Ft / As,req）', `Ft = ${fmt(stm.Ft, 2)} ${beamResult.forceUnit} · As = ${fmt(stm.AsReqCm2, 2)} cm²`, `建議 ${stm.suggestedD25Count} 支 D25 (#8)`, '● 設計值'],
  ];

  return { wallRows, stmRows };
}

export async function exportShearWallWordReport(
  model: ShearWallDeepBeamModel,
  wallResult: ShearWallSystemResult,
  beamResult: DeepBeamResult,
  projectName?: string
): Promise<void> {
  const title = (projectName || model.title || '剪力牆側力分配與深樑壓拉桿計算書').trim();
  const charts = await buildShearWallReportCharts(model, wallResult, beamResult);
  const { wallRows, stmRows } = buildShearWallTableRows(wallResult, beamResult);
  const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
  const stm = beamResult.stm;
  const stmAllPass = stm.angleOk && stm.strutOk && stm.bearingOk && stm.shearLimitOk;

  const children: (Paragraph | Table)[] = [
    ...buildEngineeringCoverPage({
      classificationBadge: 'SHEAR WALL & DEEP BEAM STM REPORT · 剪力牆與深樑計算書',
      documentCode: `SWDB-${wallResult.walls.length}W-STM`,
      projectName: title,
      title,
      subtitle: 'Rigid Diaphragm Shear Wall Torsion Distribution & Timoshenko / ACI 318 STM Deep Beam Calculation Book',
      designCode: 'ACI 318-19 Chapter 9 & Chapter 23 (Strut-and-Tie Method) · Timoshenko Shear-Deformable Beam Theory',
      overallStatus: stmAllPass ? 'PASS' : 'NG',
      dateStr: nowStr,
      kpis: [
        {
          label: '剛心座標 CR (xR, yR)',
          value: `(${fmt(wallResult.xR, 2)}, ${fmt(wallResult.yR, 2)}) m`,
          subtext: `偏心距 ex=${fmtSigned(wallResult.ex, 2)}m, ey=${fmtSigned(wallResult.ey, 2)}m`,
          tone: 'navy',
        },
        {
          label: '設計總扭矩 T_total',
          value: `${fmtSigned(wallResult.T_total, 1)} ${wallResult.momentUnit}`,
          subtext: `樓板轉角 θz = ${fmtSigned(wallResult.thetaZ_mrad, 3)} mrad`,
          tone: 'warn',
        },
        {
          label: '深樑 Timoshenko 撓度',
          value: `${fmt(beamResult.deltaTotalMm, 3)} mm`,
          subtext: `剪力貢獻 ${fmt(beamResult.shearDeflectionPct, 1)}%（放大 ${fmt(beamResult.timoshenkoAmplification, 2)}×）`,
          tone: 'sky',
        },
        {
          label: 'ACI 318 STM 綜合檢核',
          value: stmAllPass ? 'ALL PASS' : 'NG 需檢討',
          subtext: `需求主筋 ${fmt(stm.AsReqCm2, 1)} cm²（${stm.suggestedD25Count}-D25）`,
          tone: stmAllPass ? 'pass' : 'fail',
        },
      ],
      metadata: [
        { label: '剪力牆樓層尺寸', value: `${fmt(model.wallState.planWidthX, 2)} × ${fmt(model.wallState.planDepthY, 2)} m（共 ${wallResult.walls.length} 片牆）` },
        { label: '極慣性抗扭剛度 JR', value: `${fmt(wallResult.JR, 1)} ${wallResult.momentUnit}/rad` },
        { label: '深樑幾何尺寸', value: `L = ${fmt(model.beamState.spanL, 2)} m, ln = ${fmt(beamResult.clearSpanLn, 2)} m, h = ${fmt(model.beamState.depthH, 2)} m` },
        { label: '跨深比與分類', value: `ln/h = ${fmt(beamResult.clearSpanToDepthRatio, 2)}（${beamResult.isDeepBeam ? '深樑 Deep Beam' : '一般樑'}）` },
        { label: '採用單位制', value: model.unitSystem },
        { label: '版本與時間', value: `v${APP_VERSION} ｜ ${nowStr}` },
      ],
      chapters: [
        { no: 'CH 01', title: '剛性樓板剪力牆勁度、剛心與偏心扭轉分配', detail: '彎剪複合勁度公式、剛心 (xR, yR)、極慣性抗扭剛度 JR 與剪力圖' },
        { no: 'CH 02', title: '深樑 Timoshenko 剪力變形理論與撓度比較', detail: '彎曲撓度與剪力撓度疊加公式及比較曲線圖' },
        { no: 'CH 03', title: 'ACI 318 深樑壓拉桿模式 (STM) 強度與配筋檢核', detail: '斜壓桿、CCT 節點承壓、斷面剪力上限與主拉桿配筋推導' },
      ],
      figures: [
        '圖 1：剪力牆平面配置、剛心 CR 與偏心扭矩分佈圖',
        '圖 2：各剪力牆直接／扭轉剪力分配與平均剪應力檢核圖',
        '圖 3：深樑 Timoshenko vs Euler-Bernoulli 撓度比較曲線',
        '圖 4：ACI 318 深樑壓拉桿模式 (STM) 幾何桁架與檢核圖',
      ],
    }),

    // Part A: Shear Wall
    buildChapterHeading('一、剛性樓板剪力牆側向載重與扭轉分配分析'),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 1.1',
      title: '剪力牆彎剪複合勁度、剛心座標與剛性樓板扭轉分配公式',
      codeRef: 'Rigid Diaphragm Torsion Theory',
      eqNo: '(1-1)',
      formula: 'k_{i} = \\frac{1}{\\frac{H^{3}}{3 E I_{w}} + \\frac{1.2 H}{G A_{w}}}, \\quad x_{R} = \\frac{\\sum k_{yi} x_{i}}{\\sum k_{yi}}, \\quad J_{R} = \\sum k_{xi} d_{yi}^{2} + \\sum k_{yi} d_{xi}^{2}',
      substitution: `CR = (${fmt(wallResult.xR, 3)},\\; ${fmt(wallResult.yR, 3)})\\text{ m}, \\quad e_{x} = ${fmtSigned(wallResult.ex, 3)}\\text{ m}, \\quad e_{y} = ${fmtSigned(wallResult.ey, 3)}\\text{ m}, \\quad J_{R} = ${fmt(wallResult.JR, 1)}`,
      result: `設計總扭矩 T_total = ${fmtSigned(wallResult.T_total, 1)} ${wallResult.momentUnit}（自然 ${fmtSigned(wallResult.T_natural, 1)} + 意外 ${fmtSigned(wallResult.T_accidental, 1)}）；樓板轉角 θz = ${fmtSigned(wallResult.thetaZ_mrad, 3)} mrad`,
    }),
    buildSpacerParagraph(90),
    docxTable(
      ['參數項目', '數值', '參數項目', '數值'],
      [
        ['樓層平面尺寸', `${fmt(model.wallState.planWidthX, 2)} × ${fmt(model.wallState.planDepthY, 2)} m`, '剪力牆片數', `${wallResult.walls.length} 片`],
        ['剛心座標 CR', `(${fmt(wallResult.xR, 3)}, ${fmt(wallResult.yR, 3)}) m`, '質心座標 CM', `(${fmt(model.wallState.loadX, 3)}, ${fmt(model.wallState.loadY, 3)}) m`],
        ['幾何偏心距 ex / ey', `${fmtSigned(wallResult.ex, 3)} / ${fmtSigned(wallResult.ey, 3)} m`, '抗扭剛度 JR', `${fmt(wallResult.JR, 1)} ${wallResult.momentUnit}/rad`],
        ['自然 / 意外 / 總扭矩', `${fmtSigned(wallResult.T_natural, 1)} / ${fmtSigned(wallResult.T_accidental, 1)} / ${fmtSigned(wallResult.T_total, 1)} ${wallResult.momentUnit}`, '剛心平移與轉角', `uR=${fmtSigned(wallResult.uR_mm, 2)}mm, vR=${fmtSigned(wallResult.vR_mm, 2)}mm, θz=${fmtSigned(wallResult.thetaZ_mrad, 3)}mrad`],
      ]
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.wallPlanChart,
      '圖 1：剪力牆平面配置、剛心 CR、質心 CM 與偏心扭矩分布圖（300 DPI）'
    ),
    docxTable(
      ['牆編號', '向', 'Lw×tw×H (m)', `勁度 K`, `V_dir (${wallResult.forceUnit})`, `V_tor (${wallResult.forceUnit})`, `V_tot (${wallResult.forceUnit})`, `M_base (${wallResult.momentUnit})`, 'τ (MPa)', '變位角'],
      wallRows,
      [3, 4, 5, 6, 7, 8, 9]
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.wallForceChart,
      '圖 2：各剪力牆直接／扭轉剪力分配與平均剪應力檢核圖（300 DPI）'
    ),

    // Part B: Deep Beam
    buildChapterHeading('二、深樑 Timoshenko 剪力變形與 ACI 318 壓拉桿（STM）設計檢核', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 2.1',
      title: 'Timoshenko 深樑彎曲與剪力複合撓度公式',
      codeRef: 'Timoshenko Beam Theory (κ = 5/6)',
      eqNo: '(2-1)',
      formula: '\\delta_{tot} = \\delta_{b} + \\delta_{v} = \\int_{0}^{L} \\frac{M(x)\\bar{M}(x)}{E I}\\,dx + \\int_{0}^{L} \\frac{V(x)\\bar{V}(x)}{\\kappa G A}\\,dx',
      substitution: `\\delta_{tot} = ${fmt(beamResult.deltaTotalMm, 3)}\\text{ mm}, \\quad \\frac{\\delta_{v}}{\\delta_{tot}} = ${fmt(beamResult.shearDeflectionPct, 1)}\\%, \\quad \\frac{\\delta_{tot}}{\\delta_{b}} = ${fmt(beamResult.timoshenkoAmplification, 2)}\\times`,
      result: `跨深比 ln/h = ${fmt(beamResult.clearSpanToDepthRatio, 2)}（${beamResult.isDeepBeam ? '深樑：剪力變形效應顯著' : '一般樑'}）；最大剪力 Vmax = ${fmt(beamResult.Vmax, 2)} ${beamResult.forceUnit}`,
    }),
    buildSpacerParagraph(90),
    docxTable(
      ['參數項目', '數值', '參數項目', '數值'],
      [
        ['跨度 L / 淨跨 ln / 樑深 h', `${fmt(model.beamState.spanL, 2)} / ${fmt(beamResult.clearSpanLn, 2)} / ${fmt(model.beamState.depthH, 2)} m`, '跨深比 ln/h（規範判定）', `${fmt(beamResult.clearSpanToDepthRatio, 2)}（${beamResult.isDeepBeam ? '深樑' : '一般樑'}）`],
        ['反力 RA / RB', `${fmt(beamResult.RA, 2)} / ${fmt(beamResult.RB, 2)} ${beamResult.forceUnit}`, '最大剪力 / 最大彎矩', `${fmt(beamResult.Vmax, 2)} ${beamResult.forceUnit} / ${fmt(beamResult.Mmax, 2)} ${beamResult.momentUnit}`],
        ['Timoshenko 總撓度 δ_tot', `${fmt(beamResult.deltaTotalMm, 3)} mm`, '剪力變形佔比 / 放大倍率', `${fmt(beamResult.shearDeflectionPct, 1)}% / ${fmt(beamResult.timoshenkoAmplification, 2)}×`],
      ]
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.beamDeflectionChart,
      '圖 3：深樑 Timoshenko（含剪力變形）vs Euler-Bernoulli 撓度比較曲線（300 DPI）'
    ),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 2.2',
      title: 'ACI 318 壓拉桿模式 (STM) 斜壓桿、節點承壓與底部主拉桿配筋',
      codeRef: 'ACI 318-19 §9.9 & Ch. 23',
      eqNo: '(2-2)',
      formula: '\\phi F_{ns} = \\phi (0.85 \\beta_{s} f^{\\prime}_{c}) A_{cs}, \\quad \\phi F_{nn} = \\phi (0.85 \\beta_{n} f^{\\prime}_{c}) A_{nz}, \\quad A_{s,req} = \\frac{F_{t}}{\\phi f_{y}}',
      substitution: `\\theta_{min} = ${fmt(stm.minThetaDeg, 2)}^{\\circ} \\ge 25^{\\circ}, \\quad DCR_{strut} = ${fmt(stm.strutDCR, 3)}, \\quad DCR_{bearing} = ${fmt(stm.bearingDCR, 3)}, \\quad A_{s,req} = ${fmt(stm.AsReqCm2, 2)}\\text{ cm}^{2}`,
      result: `主拉桿拉力 Ft = ${fmt(stm.Ft, 2)} ${beamResult.forceUnit}，需求主筋 ${fmt(stm.AsReqCm2, 2)} cm²（建議配置 ${stm.suggestedD25Count} 支 D25）`,
      pass: stmAllPass,
    }),
    buildSpacerParagraph(90),
    docxTable(
      ['STM 檢核項目', '計算值', '規範準則 / DCR', '檢核結果'],
      stmRows,
      []
    ),
    buildSpacerParagraph(100),
    ...docxImageBlock(
      charts.beamStmChart,
      '圖 4：ACI 318 深樑壓拉桿模式（STM）幾何桁架與檢核圖（300 DPI）'
    ),
  ];

  const doc = new Document({
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 960, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `剪力牆與深樑計算書 — ${title}`,
            `${wallResult.walls.length} 片剪力牆 ｜ ACI 318 STM`,
          ),
        },
        footers: {
          default: buildEngineeringFooter(`模組 06 剪力牆與深樑分析系統 ｜ v${APP_VERSION}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerFileDownload(blob, `${sanitizeFileName(title, '剪力牆與深樑計算書')}.docx`);
}

export async function exportShearWallPdfReport(
  model: ShearWallDeepBeamModel,
  wallResult: ShearWallSystemResult,
  beamResult: DeepBeamResult,
  projectName?: string
): Promise<void> {
  await EngineeringPdfComposer.waitForFonts();

  const title = (projectName || model.title || '剪力牆側力分配與深樑壓拉桿計算書').trim();
  const charts = await buildShearWallReportCharts(model, wallResult, beamResult);
  const { wallRows, stmRows } = buildShearWallTableRows(wallResult, beamResult);

  const stmAllPass =
    beamResult.stm.angleOk &&
    beamResult.stm.strutOk &&
    beamResult.stm.bearingOk &&
    beamResult.stm.shearLimitOk;

  const composer = new EngineeringPdfComposer({
    docTitle: title,
    headerRightText: '剪力牆側力分配與深樑壓拉桿計算書',
    footerLeftText: '模組 06 剪力牆與深樑分析系統（300-DPI 高解析度計算書）',
    appVersion: APP_VERSION,
  });

  composer.drawCoverHeader(
    title,
    `${wallResult.walls.length} 片剪力牆 · 深樑 L/h = ${fmt(beamResult.spanToDepthRatio, 2)} · 單位制：${model.unitSystem}`,
    [
      {
        label: '剛心座標 CR',
        value: `(${fmt(wallResult.xR, 2)}, ${fmt(wallResult.yR, 2)}) m`,
        sub: `ex=${fmtSigned(wallResult.ex, 2)}m, ey=${fmtSigned(wallResult.ey, 2)}m`,
        accent: 'navy',
      },
      {
        label: '設計總扭矩 T_total',
        value: `${fmtSigned(wallResult.T_total, 1)} ${wallResult.momentUnit}`,
        sub: `樓板轉角 θz = ${fmtSigned(wallResult.thetaZ_mrad, 3)} mrad`,
        accent: 'amber',
      },
      {
        label: '深樑 Timoshenko 撓度',
        value: `${fmt(beamResult.deltaTotalMm, 3)} mm`,
        sub: `剪力貢獻 ${fmt(beamResult.shearDeflectionPct, 1)}%（放大 ${fmt(beamResult.timoshenkoAmplification, 2)}×）`,
        accent: 'blue',
      },
      {
        label: 'ACI 318 STM 綜合檢核',
        value: stmAllPass ? '● 全部通過 OK' : '✖ 存在超限項',
        sub: `需求主筋 ${fmt(beamResult.stm.AsReqCm2, 1)} cm²（${beamResult.stm.suggestedD25Count}-D25）`,
        accent: stmAllPass ? 'emerald' : 'rose',
      },
    ],
    'SHEAR WALL TORSION & DEEP BEAM STM CALCULATION REPORT'
  );

  composer.drawSectionTitle('一、剛性樓板剪力牆側力與扭轉分配分析');
  if (charts.wallPlanChart) {
    await composer.drawChartImage(
      charts.wallPlanChart,
      '圖 1：剪力牆樓層平面配置、剛心 CR、質心 CM 與偏心距示意圖（300 DPI）'
    );
  }

  composer.drawParagraph('表 1-1　各剪力牆勁度、直接／扭轉分配剪力、傾倒彎矩與剪應力明細表', {
    bold: true,
    size: 9.0,
  });
  composer.drawTable(
    ['牆名', '向', 'Lw×tw×H', '勁度 K', 'V_dir', 'V_tor', 'V_tot', 'M_base', 'τ(MPa)', '變位角'],
    wallRows,
    {
      alignments: ['left', 'center', 'center', 'right', 'right', 'right', 'right', 'right', 'right', 'right'] as PdfCellAlign[],
      colWidths: [0.85, 0.45, 1.35, 0.95, 0.9, 0.9, 0.95, 0.95, 0.85, 0.85],
      monoCols: [3, 4, 5, 6, 7, 8, 9],
      compact: true,
    }
  );

  if (charts.wallForceChart) {
    await composer.drawChartImage(
      charts.wallForceChart,
      '圖 2：各剪力牆直接／扭轉剪力分配與平均剪應力檢核圖（300 DPI）'
    );
  }

  composer.drawSectionTitle('二、深樑 Timoshenko 剪力變形與 ACI 318 壓拉桿（STM）檢核');
  if (charts.beamDeflectionChart) {
    await composer.drawChartImage(
      charts.beamDeflectionChart,
      '圖 3：深樑 Timoshenko（含剪力變形）vs Euler-Bernoulli 撓度比較曲線（300 DPI）'
    );
  }

  composer.drawParagraph('表 2-1　ACI 318 深樑壓拉桿模式（STM）強度與構造檢核表', {
    bold: true,
    size: 9.0,
  });
  composer.drawTable(
    ['STM 檢核項目', '計算值', '規範準則 / DCR', '檢核結果'],
    stmRows,
    {
      alignments: ['left', 'left', 'left', 'center'] as PdfCellAlign[],
      colWidths: [2.2, 2.3, 1.8, 0.9],
      compact: false,
    }
  );

  if (charts.beamStmChart) {
    await composer.drawChartImage(
      charts.beamStmChart,
      '圖 4：ACI 318 深樑壓拉桿模式（STM）幾何桁架受力與 DCR 檢核圖（300 DPI）'
    );
  }

  const allWarnings = [...wallResult.warnings, ...beamResult.warnings];
  if (allWarnings.length > 0) {
    composer.drawCallout('分析提醒與規範檢核建議', allWarnings, 'warning');
  }

  composer.save(`${sanitizeFileName(title, '剪力牆與深樑計算書')}.pdf`);
}
