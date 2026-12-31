import {
  escapeXml,
  svgStringToHiResPng,
  type HiResImageAsset,
} from '../../../utils/hiresReportEngine';
import type {
  DynamicsAnalysisResult,
  ShearBuildingModel,
} from '../types/dynamics';

const TF_DIV = 9.80665;

export interface DynamicsReportCharts {
  modeShapes: HiResImageAsset | null;
  responseSpectrum: HiResImageAsset | null;
  storyShearDrift: HiResImageAsset | null;
}

function fmt(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '0';
  return Math.abs(val) < 1e-10 ? (0).toFixed(digits) : val.toFixed(digits);
}

/**
 * 圖 1：前 N 階振態形狀比較圖 (Mode Shapes)
 */
function buildModeShapesSvg(
  model: ShearBuildingModel,
  result: DynamicsAnalysisResult,
  projectName?: string
): string {
  const modesToShow = result.modes.slice(0, Math.min(4, result.modes.length));
  const count = Math.max(1, modesToShow.length);
  const width = 860;
  const height = 400;

  const padL = 66;
  const padR = 26;
  const padT = 66;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const slotW = plotW / count;
  const maxElev = Math.max(result.totalHeightM, 1);

  const yOfElev = (elev: number) => padT + plotH - (elev / maxElev) * plotH;
  const modeColors = ['#2563EB', '#059669', '#D97706', '#7C3AED'];

  // Elevation gridlines
  const elevLines: string[] = [];
  elevLines.push(
    `<line x1="${padL}" y1="${yOfElev(0).toFixed(1)}" x2="${width - padR}" y2="${yOfElev(0).toFixed(1)}" stroke="#334155" stroke-width="1.6"/>`
  );
  elevLines.push(
    `<text x="${padL - 8}" y="${(yOfElev(0) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#334155">GL (0m)</text>`
  );

  for (const story of result.stories) {
    const y = yOfElev(story.elevationM);
    elevLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="4 3"/>`
    );
    elevLines.push(
      `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">${escapeXml(story.label)}</text>`
    );
  }

  const modePanels: string[] = [];
  modesToShow.forEach((mode, idx) => {
    const color = modeColors[idx % modeColors.length];
    const cx = padL + slotW * idx + slotW / 2;
    const ampPx = Math.min(slotW * 0.36, 72);

    const phiArr = mode.phiTopOne.length === result.stories.length ? mode.phiTopOne : mode.phi;
    const maxAbsPhi = Math.max(...phiArr.map((v) => Math.abs(v)), 1e-6);

    const pts: Array<{ x: number; y: number; val: number; label: string }> = [
      { x: cx, y: yOfElev(0), val: 0, label: 'GL' },
    ];
    result.stories.forEach((story, sIdx) => {
      const norm = (phiArr[sIdx] ?? 0) / maxAbsPhi;
      pts.push({
        x: cx + norm * ampPx,
        y: yOfElev(story.elevationM),
        val: phiArr[sIdx] ?? 0,
        label: story.label,
      });
    });

    const polyPoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPoints = [
      `${cx.toFixed(1)},${yOfElev(0).toFixed(1)}`,
      ...pts.slice(1).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
      `${cx.toFixed(1)},${yOfElev(maxElev).toFixed(1)}`,
    ].join(' ');

    const headerBoxW = Math.min(slotW - 14, 176);
    const headerX = cx - headerBoxW / 2;

    const dotsAndLabels = pts
      .slice(1)
      .map((p) => {
        const dx = p.val >= 0 ? 7 : -7;
        const anchor = p.val >= 0 ? 'start' : 'end';
        return [
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.2" fill="#FFFFFF" stroke="${color}" stroke-width="2.2"/>`,
          `<text x="${(p.x + dx).toFixed(1)}" y="${(p.y + 3.5).toFixed(1)}" text-anchor="${anchor}" font-size="9.5" font-weight="600" fill="#1E293B" font-family="'Consolas','Courier New',monospace">${fmt(p.val, 2)}</text>`,
        ].join('');
      })
      .join('');

    modePanels.push(`
      <g>
        <rect x="${headerX.toFixed(1)}" y="34" width="${headerBoxW.toFixed(1)}" height="24" rx="5" fill="#F8FAFC" stroke="${color}" stroke-width="1.2"/>
        <text x="${cx.toFixed(1)}" y="49.5" text-anchor="middle" font-size="10.5" font-weight="700" fill="${color}">Mode ${mode.modeNumber} · T=${fmt(mode.periodSec, 3)}s</text>
        <line x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${yOfElev(0).toFixed(1)}" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>
        <polygon points="${areaPoints}" fill="${color}" fill-opacity="0.10"/>
        <polyline points="${polyPoints}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
        <rect x="${(cx - 8).toFixed(1)}" y="${yOfElev(0).toFixed(1)}" width="16" height="5" fill="#475569"/>
        ${dotsAndLabels}
        <text x="${cx.toFixed(1)}" y="${height - 22}" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">f${mode.modeNumber} = ${fmt(mode.freqHz, 2)} Hz · Meff = ${fmt(mode.effectiveMassPct, 1)}%</text>
        <text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="9.5" fill="#64748B">Γ${mode.modeNumber} = ${fmt(mode.participationFactor, 3)} · SaD = ${fmt(mode.SaDesignG, 3)}g</text>
      </g>
    `);
  });

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="22" font-size="13.5" font-weight="700" fill="#0F172A">結構模態振形與動態特徵圖（${escapeXml(projectName?.trim() || model.title)} · 共 ${result.storyCount} 層）</text>
  <text x="${width - 20}" y="22" text-anchor="end" font-size="10.5" fill="#475569">累計有效質量比（前 ${result.includedModesCount} 階）：${fmt(result.cumMassPctIncluded, 1)}%（${result.passes90PctRule ? '符合 ≥90%' : '未達 90%'}）</text>
  ${elevLines.join('\n')}
  ${modePanels.join('\n')}
</svg>`.trim();
}

/**
 * 圖 2：台灣耐震規範反應譜與模態週期落點圖
 */
function buildResponseSpectrumSvg(result: DynamicsAnalysisResult): string {
  const width = 860;
  const height = 390;
  const padL = 68;
  const padR = 30;
  const padT = 56;
  const padB = 54;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const curve = result.spectrum.curve;
  const maxModeT = Math.max(...result.modes.map((m) => m.periodSec), 1.5);
  const maxT = Math.min(Math.max(maxModeT * 1.35, 3.0), curve[curve.length - 1]?.T ?? 4.0);
  const filteredCurve = curve.filter((pt) => pt.T <= maxT + 0.05);
  const maxSaRaw = Math.max(
    ...filteredCurve.map((p) => Math.max(p.SaElastic, p.SaDesign)),
    ...result.modes.map((m) => Math.max(m.SaElasticG, m.SaDesignG)),
    0.5
  );
  const yMax = Math.ceil(maxSaRaw * 10) / 10 + 0.1;

  const xOfT = (T: number) => padL + (Math.min(Math.max(T, 0), maxT) / maxT) * plotW;
  const yOfSa = (sa: number) => padT + plotH - (Math.min(Math.max(sa, 0), yMax) / yMax) * plotH;

  // Grid
  const gridParts: string[] = [];
  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const val = (yMax * i) / yTicks;
    const y = yOfSa(val);
    gridParts.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`
    );
    gridParts.push(
      `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#475569" font-family="'Consolas','Courier New',monospace">${fmt(val, 2)}</text>`
    );
  }
  const xStep = maxT <= 2.5 ? 0.5 : 0.5;
  for (let t = 0; t <= maxT + 1e-6; t += xStep) {
    const x = xOfT(t);
    gridParts.push(
      `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + plotH}" stroke="#F1F5F9" stroke-width="1"/>`
    );
    gridParts.push(
      `<text x="${x.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" font-size="10" fill="#475569" font-family="'Consolas','Courier New',monospace">${fmt(t, 1)}</text>`
    );
  }

  const elasticPts = filteredCurve
    .map((p) => `${xOfT(p.T).toFixed(1)},${yOfSa(p.SaElastic).toFixed(1)}`)
    .join(' ');
  const designPts = filteredCurve
    .map((p) => `${xOfT(p.T).toFixed(1)},${yOfSa(p.SaDesign).toFixed(1)}`)
    .join(' ');
  const designAreaPts = [
    `${xOfT(0).toFixed(1)},${yOfSa(0).toFixed(1)}`,
    ...filteredCurve.map((p) => `${xOfT(p.T).toFixed(1)},${yOfSa(p.SaDesign).toFixed(1)}`),
    `${xOfT(filteredCurve[filteredCurve.length - 1]?.T ?? maxT).toFixed(1)},${yOfSa(0).toFixed(1)}`,
  ].join(' ');

  const modeColors = ['#DC2626', '#059669', '#D97706', '#7C3AED', '#0284C7'];
  const modeMarkers = result.modes.slice(0, Math.min(5, result.modes.length)).map((m, idx) => {
    const col = modeColors[idx % modeColors.length];
    const x = xOfT(m.periodSec);
    const yD = yOfSa(m.SaDesignG);
    const yE = yOfSa(m.SaElasticG);
    const labelY = Math.max(padT + 14, yD - 12 - (idx % 2) * 14);
    return `
      <line x1="${x.toFixed(1)}" y1="${yE.toFixed(1)}" x2="${x.toFixed(1)}" y2="${yOfSa(0).toFixed(1)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.75"/>
      <circle cx="${x.toFixed(1)}" cy="${yE.toFixed(1)}" r="3.5" fill="#FFFFFF" stroke="${col}" stroke-width="1.8"/>
      <circle cx="${x.toFixed(1)}" cy="${yD.toFixed(1)}" r="4.8" fill="${col}" stroke="#FFFFFF" stroke-width="1.5"/>
      <text x="${(x + 5).toFixed(1)}" y="${labelY.toFixed(1)}" font-size="9.5" font-weight="700" fill="${col}">T${m.modeNumber}=${fmt(m.periodSec, 2)}s (${fmt(m.SaDesignG, 3)}g)</text>
    `;
  });

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">台灣耐震設計反應譜與結構振態週期落點圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">${escapeXml(result.spectrum.locationLabel)} · ${escapeXml(result.spectrum.soilLabel)} · §3.2 k_adj(T₁=${escapeXml(result.spectrum.dynamicT1PlainSymbol)}=${fmt(result.spectrum.dynamicT1Sec, 3)}s)=${fmt(result.spectrum.dynamicAdjustmentFactor, 4)} · ξ=${fmt(result.spectrum.dampingPct, 1)}%</text>
  <!-- Legend -->
  <g transform="translate(${width - 280}, 16)">
    <line x1="0" y1="6" x2="22" y2="6" stroke="#64748B" stroke-width="2" stroke-dasharray="5 3"/>
    <text x="28" y="10" font-size="10" fill="#334155">彈性譜 ${escapeXml(result.spectrum.activeSpectrumSymbol)}(T)</text>
    <line x1="128" y1="6" x2="150" y2="6" stroke="#2563EB" stroke-width="2.6"/>
    <text x="156" y="10" font-size="10" font-weight="700" fill="#1D4ED8">設計譜 Sa,design(T)</text>
  </g>
  ${gridParts.join('\n')}
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#334155" stroke-width="1.3"/>
  <polygon points="${designAreaPts}" fill="#2563EB" fill-opacity="0.10"/>
  <polyline points="${elasticPts}" fill="none" stroke="#64748B" stroke-width="2" stroke-dasharray="6 4"/>
  <polyline points="${designPts}" fill="none" stroke="#2563EB" stroke-width="2.6" stroke-linejoin="round"/>
  ${modeMarkers.join('\n')}
  <text x="${padL + plotW / 2}" y="${height - 12}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">結構週期 T (sec)</text>
  <text x="18" y="${padT + plotH / 2}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155" transform="rotate(-90 18 ${padT + plotH / 2})">譜加速度 Sa (g)</text>
</svg>`.trim();
}

/**
 * 圖 3：樓層設計剪力（CQC / SRSS / 靜力法）與層間變位角檢核圖
 */
function buildStoryShearDriftSvg(
  model: ShearBuildingModel,
  result: DynamicsAnalysisResult
): string {
  const width = 860;
  const height = 400;
  const isTf = model.unitSystem === 'tf-m';
  const fScale = isTf ? 1 / TF_DIV : 1;
  const fUnit = isTf ? 'tf' : 'kN';

  const storiesTopDown = [...result.stories].reverse();
  const n = Math.max(1, storiesTopDown.length);

  // Left panel: Story Shear; Right panel: Drift Ratio
  const leftX = 68;
  const leftW = 355;
  const rightX = 496;
  const rightW = 334;
  const padT = 66;
  const padB = 48;
  const plotH = height - padT - padB;
  const rowH = plotH / n;

  const maxShear = Math.max(
    ...storiesTopDown.map((s) =>
      Math.max(s.scaledShearCqcKN, s.scaledShearSrssKN, s.shearStaticKN) * fScale
    ),
    1
  );
  const maxDriftPermille = Math.max(
    6.0,
    ...storiesTopDown.map((s) => Math.max(s.driftCheckCqc, s.driftCheckSrss) * 1000 * 1.15)
  );

  const leftBars: string[] = [];
  const rightBars: string[] = [];

  storiesTopDown.forEach((s, idx) => {
    const cy = padT + idx * rowH + rowH / 2;
    const barH = Math.min(rowH * 0.25, 11);

    const vCqc = s.scaledShearCqcKN * fScale;
    const vSrss = s.scaledShearSrssKN * fScale;
    const vStat = s.shearStaticKN * fScale;

    const wCqc = (vCqc / maxShear) * leftW;
    const wSrss = (vSrss / maxShear) * leftW;
    const wStat = (vStat / maxShear) * leftW;

    leftBars.push(`
      <text x="${leftX - 8}" y="${(cy + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#334155">${escapeXml(s.label)}</text>
      <rect x="${leftX}" y="${(cy - barH * 1.45).toFixed(1)}" width="${Math.max(wCqc, 1).toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="#2563EB"/>
      <rect x="${leftX}" y="${(cy - barH * 0.35).toFixed(1)}" width="${Math.max(wSrss, 1).toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="#10B981"/>
      <rect x="${leftX}" y="${(cy + barH * 0.75).toFixed(1)}" width="${Math.max(wStat, 1).toFixed(1)}" height="${barH.toFixed(1)}" rx="2" fill="#94A3B8"/>
      <text x="${(leftX + wCqc + 4).toFixed(1)}" y="${(cy - barH * 0.6).toFixed(1)}" font-size="9" font-weight="700" fill="#1D4ED8" font-family="'Consolas','Courier New',monospace">${fmt(vCqc, 1)}</text>
    `);

    const driftCqc = s.driftCheckCqc * 1000;
    const driftW = (driftCqc / maxDriftPermille) * rightW;
    const driftColor = s.driftOkCqc ? '#059669' : '#DC2626';
    const dBarH = Math.min(rowH * 0.45, 16);

    rightBars.push(`
      <text x="${rightX - 8}" y="${(cy + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="#334155">${escapeXml(s.label)}</text>
      <rect x="${rightX}" y="${(cy - dBarH / 2).toFixed(1)}" width="${Math.max(driftW, 1).toFixed(1)}" height="${dBarH.toFixed(1)}" rx="3" fill="${driftColor}" fill-opacity="0.88"/>
      <text x="${(rightX + driftW + 5).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-size="9.5" font-weight="700" fill="${driftColor}" font-family="'Consolas','Courier New',monospace">${fmt(driftCqc, 2)}‰ ${s.driftOkCqc ? 'OK' : 'NG'}</text>
    `);
  });

  const limitX = rightX + (5.0 / maxDriftPermille) * rightW;

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#CBD5E1" stroke-width="1"/>
  <text x="20" y="23" font-size="13.5" font-weight="700" fill="#0F172A">各樓層設計層剪力（§3.3 標定後）與層間變位角（§2.15 檢核）圖</text>
  <text x="20" y="40" font-size="10.5" fill="#475569">標定係數 γ_CQC = ${fmt(result.spectrum.scaleFactorCqc, 3)} · 設計基底剪力 V_CQC = ${fmt(result.spectrum.VdynScaledCqcKN * fScale, 1)} ${fUnit} · 靜力基準 V_d = ${fmt(result.spectrum.VstaticKN * fScale, 1)} ${fUnit}</text>

  <!-- Left Panel Title & Legend -->
  <text x="${leftX}" y="58" font-size="11" font-weight="700" fill="#0F172A">(a) 樓層設計剪力分布 (${fUnit})</text>
  <g transform="translate(${leftX + 160}, 49)">
    <rect x="0" y="0" width="10" height="8" rx="1.5" fill="#2563EB"/>
    <text x="14" y="8" font-size="9.5" fill="#334155">CQC</text>
    <rect x="48" y="0" width="10" height="8" rx="1.5" fill="#10B981"/>
    <text x="62" y="8" font-size="9.5" fill="#334155">SRSS</text>
    <rect x="102" y="0" width="10" height="8" rx="1.5" fill="#94A3B8"/>
    <text x="116" y="8" font-size="9.5" fill="#334155">01 靜力</text>
  </g>
  <rect x="${leftX}" y="${padT}" width="${leftW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  ${leftBars.join('\n')}
  <text x="${leftX + leftW / 2}" y="${height - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">樓層設計剪力 V (${fUnit})</text>

  <!-- Right Panel Title & Limit Line -->
  <text x="${rightX}" y="58" font-size="11" font-weight="700" fill="#0F172A">(b) 層間變位角檢核 θ_CQC (‰)</text>
  <rect x="${rightX}" y="${padT}" width="${rightW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  <line x1="${limitX.toFixed(1)}" y1="${padT}" x2="${limitX.toFixed(1)}" y2="${padT + plotH}" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="5 3"/>
  <text x="${(limitX + 4).toFixed(1)}" y="${padT + 12}" font-size="9.5" font-weight="700" fill="#DC2626">限值 5.0‰</text>
  ${rightBars.join('\n')}
  <text x="${rightX + rightW / 2}" y="${height - 14}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">層間相對側向位移角 Δ/h (‰)</text>
</svg>`.trim();
}

export async function buildDynamicsReportCharts(
  model: ShearBuildingModel,
  result: DynamicsAnalysisResult,
  projectName?: string
): Promise<DynamicsReportCharts> {
  const [modeShapes, responseSpectrum, storyShearDrift] = await Promise.all([
    svgStringToHiResPng(buildModeShapesSvg(model, result, projectName), {
      title: '結構模態振形特徵圖',
      logicalWidth: 860,
      logicalHeight: 400,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildResponseSpectrumSvg(result), {
      title: '台灣耐震設計反應譜與模態落點圖',
      logicalWidth: 860,
      logicalHeight: 390,
      displayWidth: 560,
      scale: 3,
    }),
    svgStringToHiResPng(buildStoryShearDriftSvg(model, result), {
      title: '各樓層設計層剪力與層間變位角檢核圖',
      logicalWidth: 860,
      logicalHeight: 400,
      displayWidth: 560,
      scale: 3,
    }),
  ]);

  return { modeShapes, responseSpectrum, storyShearDrift };
}
