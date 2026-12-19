import type { BuriedPipeInput, BuriedPipeResult } from '../types/pipe';
import { escapeXml, svgStringToHiResPng, type HiResImageAsset } from '../../../utils/hiresReportEngine';

export interface PipeReportCharts {
  crossSectionChart: HiResImageAsset | null;
  sensitivityChart: HiResImageAsset | null;
}

function buildPipeCrossSectionSvg(input: BuriedPipeInput, result: BuriedPipeResult): string {
  const { shared, case1, case2 } = result;
  const W = 900;
  const H = 430;

  const drawPanel = (
    ox: number,
    title: string,
    subtitle: string,
    coverM: number,
    deadKpa: number,
    liveKpa: number,
    totalKpa: number,
    defPct: number,
    defMm: number,
    pass: boolean,
    spreadW: number,
    isVehicle: boolean,
    isOverlap: boolean,
  ): string => {
    const pw = 420;
    const groundY = 128;
    const maxCover = Math.max(case1.coverDepthM, case2.coverDepthM, 2.0);
    const soilDepthPx = Math.max(58, Math.min(132, (coverM / maxCover) * 124));
    const pipeR = 46;
    const pipeCy = groundY + soilDepthPx + pipeR;
    const cx = ox + pw / 2;

    // Exaggerated deformed ellipse for visual clarity
    const exag = Math.min(9, Math.max(2, defPct * 2.2));
    const rx = pipeR + exag;
    const ry = pipeR - exag;

    // Dispersion cone width scaled visually
    const topW = isVehicle ? (isOverlap ? 92 : 42) : 64;
    const botW = Math.min(250, Math.max(topW + 30, spreadW * 48));

    // Groundwater elevation above pipe crown
    const effHw = Math.min(input.groundwaterHeightM, coverM);
    const hasGw = effHw > 0.01;
    const gwY = groundY + soilDepthPx * (1 - effHw / Math.max(coverM, 0.01));

    const badgeColor = pass ? '#047857' : '#B91C1C';
    const badgeBg = pass ? '#ECFDF5' : '#FEF2F2';

    return `
      <g>
        <rect x="${ox}" y="14" width="${pw}" height="402" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.2"/>
        <rect x="${ox}" y="14" width="${pw}" height="42" rx="8" fill="#0F172A"/>
        <rect x="${ox}" y="44" width="${pw}" height="12" fill="#0F172A"/>
        <text x="${ox + 14}" y="35" font-size="13.5" font-weight="700" fill="#F8FAFC">${escapeXml(title)}</text>
        <text x="${ox + 14}" y="50" font-size="10.5" fill="#94A3B8">${escapeXml(subtitle)}</text>
        <rect x="${ox + pw - 74}" y="23" width="60" height="22" rx="4" fill="${badgeBg}" stroke="${badgeColor}" stroke-width="1"/>
        <text x="${ox + pw - 44}" y="38" text-anchor="middle" font-size="11" font-weight="700" fill="${badgeColor}">${pass ? 'OK' : 'NG'}</text>

        <!-- Soil fill -->
        <rect x="${ox + 18}" y="${groundY}" width="${pw - 36}" height="${340 - groundY}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
        <!-- Ground surface line -->
        <line x1="${ox + 14}" y1="${groundY}" x2="${ox + pw - 14}" y2="${groundY}" stroke="#334155" stroke-width="2.2"/>

        <!-- Load icon on surface -->
        ${
          isVehicle
            ? `
          <rect x="${cx - 56}" y="${groundY - 38}" width="112" height="22" rx="3" fill="#1E3A5F"/>
          <text x="${cx}" y="${groundY - 23}" text-anchor="middle" font-size="10" font-weight="700" fill="#FFFFFF">AASHTO HL-93 車輪</text>
          <circle cx="${cx - 32}" cy="${groundY - 9}" r="9" fill="#0F172A" stroke="#94A3B8" stroke-width="2"/>
          <circle cx="${cx + 32}" cy="${groundY - 9}" r="9" fill="#0F172A" stroke="#94A3B8" stroke-width="2"/>
        `
            : `
          <rect x="${cx - 46}" y="${groundY - 38}" width="92" height="22" rx="3" fill="#B45309"/>
          <text x="${cx}" y="${groundY - 23}" text-anchor="middle" font-size="10" font-weight="700" fill="#FFFFFF">施工夯實機具</text>
          <rect x="${cx - 32}" y="${groundY - 14}" width="64" height="12" rx="5" fill="#475569"/>
        `
        }

        <!-- Stress dispersion trapezoid -->
        <polygon points="${cx - topW / 2},${groundY} ${cx + topW / 2},${groundY} ${cx + botW / 2},${groundY + soilDepthPx} ${cx - botW / 2},${groundY + soilDepthPx}" fill="#0284C7" fill-opacity="0.14" stroke="#0284C7" stroke-width="1.4" stroke-dasharray="5,3"/>
        <text x="${cx}" y="${groundY + soilDepthPx * 0.52}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#0369A1">活載擴散寬 ${spreadW.toFixed(2)} m</text>

        <!-- Groundwater line -->
        ${
          hasGw
            ? `
          <line x1="${ox + 22}" y1="${gwY.toFixed(1)}" x2="${ox + pw - 22}" y2="${gwY.toFixed(1)}" stroke="#0284C7" stroke-width="1.4" stroke-dasharray="7,4"/>
          <text x="${ox + pw - 26}" y="${(gwY - 4).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="600" fill="#0369A1">G.W.L. (hw=${effHw.toFixed(2)}m)</text>
        `
            : ''
        }

        <!-- Cover depth dimension line -->
        <line x1="${ox + 44}" y1="${groundY}" x2="${ox + 44}" y2="${groundY + soilDepthPx}" stroke="#0F172A" stroke-width="1.2"/>
        <line x1="${ox + 38}" y1="${groundY}" x2="${ox + 50}" y2="${groundY}" stroke="#0F172A" stroke-width="1.2"/>
        <line x1="${ox + 38}" y1="${groundY + soilDepthPx}" x2="${ox + 50}" y2="${groundY + soilDepthPx}" stroke="#0F172A" stroke-width="1.2"/>
        <text x="${ox + 52}" y="${groundY + soilDepthPx / 2 + 4}" font-size="11" font-weight="700" fill="#0F172A">H = ${coverM.toFixed(2)} m</text>

        <!-- Original undeformed circular pipe (dashed) -->
        <circle cx="${cx}" cy="${pipeCy}" r="${pipeR}" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4,3"/>
        <!-- Deformed elliptical steel pipe -->
        <ellipse cx="${cx}" cy="${pipeCy}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="#E0F2FE" fill-opacity="0.65" stroke="#0369A1" stroke-width="3.2"/>
        <ellipse cx="${cx}" cy="${pipeCy}" rx="${(rx - 4).toFixed(1)}" ry="${(ry - 4).toFixed(1)}" fill="#FFFFFF" stroke="#0284C7" stroke-width="0.9"/>
        <text x="${cx}" y="${pipeCy - 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A">Ø${input.diameterMm}×t${input.thicknessMm}</text>
        <text x="${cx}" y="${pipeCy + 11}" text-anchor="middle" font-size="10" fill="#0369A1">Δx=${defMm.toFixed(1)}mm (${defPct.toFixed(2)}%)</text>

        <!-- Bottom KPI summary strip inside panel -->
        <rect x="${ox + 18}" y="350" width="${pw - 36}" height="54" rx="5" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="0.9"/>
        <text x="${ox + 30}" y="369" font-size="10.5" fill="#334155">覆土靜載 Pd = <tspan font-weight="700" fill="#0F172A">${deadKpa.toFixed(1)} kPa</tspan>   ｜   活載 PL = <tspan font-weight="700" fill="#0369A1">${liveKpa.toFixed(1)} kPa</tspan></text>
        <text x="${ox + 30}" y="391" font-size="10.5" fill="#334155">總壓 Ptot = <tspan font-weight="700" fill="#0F172A">${totalKpa.toFixed(1)} kPa</tspan>   ｜   限值 [Δx/D] = <tspan font-weight="700" fill="${badgeColor}">${shared.allowableDeflectionPct.toFixed(2)}%</tspan></text>
      </g>
    `;
  };

  const left = drawPanel(
    18,
    '工況一：施工回填夯實階段',
    `F1 = ${case1.effectiveForceKN.toFixed(1)} kN ｜ α1 = ${input.stressSpreadAlpha1.toFixed(2)} ｜ DL1 = ${input.deflectionLag1.toFixed(1)}`,
    case1.coverDepthM,
    case1.deadLoadKpa,
    case1.liveLoadKpa,
    case1.totalPressureKpa,
    case1.deflectionPct,
    case1.deflectionMm,
    case1.overallPass,
    case1.spreadWidthM,
    false,
    false,
  );

  const right = drawPanel(
    462,
    '工況二：完工通車車輛階段',
    `Pw = ${input.wheelLoadKN.toFixed(1)} kN ｜ IM = ${case2.impactFactorPct.toFixed(1)}% ｜ DL2 = ${input.deflectionLag2.toFixed(1)}`,
    case2.coverDepthM,
    case2.deadLoadKpa,
    case2.liveLoadKpa,
    case2.totalPressureKpa,
    case2.deflectionPct,
    case2.deflectionMm,
    case2.overallPass,
    case2.effectiveTotalWidthM,
    true,
    case2.isOverlapping,
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Microsoft JhengHei, PingFang TC, Noto Sans TC, Arial, sans-serif">
    <rect width="${W}" height="${H}" fill="#FFFFFF"/>
    ${left}
    ${right}
  </svg>`;
}

function buildPipeSensitivitySvg(input: BuriedPipeInput, result: BuriedPipeResult): string {
  const { shared, case1, case2, minCover, curvePoints } = result;
  const W = 900;
  const H = 370;
  const pts = curvePoints.length > 1 ? curvePoints : [];
  const minH = pts.length ? pts[0].coverDepthM : 0.3;
  const maxH = pts.length ? pts[pts.length - 1].coverDepthM : 6.0;
  const spanH = Math.max(0.5, maxH - minH);

  // Left chart: Deflection % vs Cover depth H
  const lx0 = 66;
  const ly0 = 56;
  const lw = 358;
  const lh = 236;
  const maxDef = Math.max(
    shared.allowableDeflectionPct * 1.4,
    ...pts.map((p) => Math.max(p.case1DeflectionPct, p.case2DeflectionPct)),
    1.0,
  );

  const mapLx = (h: number) => lx0 + ((h - minH) / spanH) * lw;
  const mapLy = (v: number) => ly0 + lh - (Math.min(v, maxDef) / maxDef) * lh;

  const c1DefPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapLx(p.coverDepthM).toFixed(1)},${mapLy(p.case1DeflectionPct).toFixed(1)}`).join(' ');
  const c2DefPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapLx(p.coverDepthM).toFixed(1)},${mapLy(p.case2DeflectionPct).toFixed(1)}`).join(' ');
  const allowY = mapLy(shared.allowableDeflectionPct);

  // Right chart: Total Pressure & Allowable Buckling Pressure vs Cover depth H
  const rx0 = 514;
  const ry0 = 56;
  const rw = 358;
  const rh = 236;
  const maxP = Math.max(
    ...pts.map((p) => Math.max(p.case1TotalPressureKpa, p.case2TotalPressureKpa, p.case1AllowableBucklingKpa)),
    100,
  ) * 1.1;

  const mapRx = (h: number) => rx0 + ((h - minH) / spanH) * rw;
  const mapRy = (v: number) => ry0 + rh - (Math.min(v, maxP) / maxP) * rh;

  const c1PPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapRx(p.coverDepthM).toFixed(1)},${mapRy(p.case1TotalPressureKpa).toFixed(1)}`).join(' ');
  const c2PPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapRx(p.coverDepthM).toFixed(1)},${mapRy(p.case2TotalPressureKpa).toFixed(1)}`).join(' ');
  const qaPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${mapRx(p.coverDepthM).toFixed(1)},${mapRy(p.case1AllowableBucklingKpa).toFixed(1)}`).join(' ');

  const gridLines = (x0: number, y0: number, w: number, h: number, yMax: number, unit: string, yDec: number) => {
    const lines: string[] = [];
    for (let i = 0; i <= 5; i++) {
      const y = y0 + (h * i) / 5;
      const val = yMax * (1 - i / 5);
      lines.push(`<line x1="${x0}" y1="${y.toFixed(1)}" x2="${x0 + w}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="0.9"/>`);
      lines.push(`<text x="${x0 - 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#475569">${val.toFixed(yDec)}</text>`);
    }
    for (let i = 0; i <= 5; i++) {
      const x = x0 + (w * i) / 5;
      const hv = minH + (spanH * i) / 5;
      lines.push(`<line x1="${x.toFixed(1)}" y1="${y0}" x2="${x.toFixed(1)}" y2="${y0 + h}" stroke="#F1F5F9" stroke-width="0.9"/>`);
      lines.push(`<text x="${x.toFixed(1)}" y="${y0 + h + 16}" text-anchor="middle" font-size="10" fill="#475569">${hv.toFixed(1)}</text>`);
    }
    lines.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#64748B" stroke-width="1.2"/>`);
    lines.push(`<text x="${x0 + w / 2}" y="${y0 + h + 34}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">覆土深度 H (m)</text>`);
    lines.push(`<text x="${x0 - 44}" y="${y0 + h / 2}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155" transform="rotate(-90 ${x0 - 44} ${y0 + h / 2})">${escapeXml(unit)}</text>`);
    return lines.join('');
  };

  const hMinMarker =
    minCover.minSafeCoverStep01M !== null &&
    minCover.minSafeCoverStep01M >= minH &&
    minCover.minSafeCoverStep01M <= maxH
      ? `<line x1="${mapLx(minCover.minSafeCoverStep01M).toFixed(1)}" y1="${ly0}" x2="${mapLx(minCover.minSafeCoverStep01M).toFixed(1)}" y2="${ly0 + lh}" stroke="#059669" stroke-width="1.5" stroke-dasharray="4,3"/>
         <text x="${(mapLx(minCover.minSafeCoverStep01M) + 4).toFixed(1)}" y="${ly0 + 14}" font-size="9.5" font-weight="700" fill="#047857">Hmin=${minCover.minSafeCoverStep01M.toFixed(1)}m</text>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Microsoft JhengHei, PingFang TC, Noto Sans TC, Arial, sans-serif">
    <rect width="${W}" height="${H}" fill="#FFFFFF"/>
    <text x="${lx0 + lw / 2}" y="26" text-anchor="middle" font-size="13" font-weight="700" fill="#0F172A">(a) 覆土深度 vs 徑向變形率 Δx/D (%)</text>
    <text x="${rx0 + rw / 2}" y="26" text-anchor="middle" font-size="13" font-weight="700" fill="#0F172A">(b) 覆土深度 vs 總壓力 Ptot 與允許挫屈壓力 qa (kPa)</text>

    ${gridLines(lx0, ly0, lw, lh, maxDef, '徑向變形率 Δx/D (%)', 1)}
    ${gridLines(rx0, ry0, rw, rh, maxP, '垂直壓力 / 挫屈壓力 (kPa)', 0)}

    <!-- Left plot curves -->
    <line x1="${lx0}" y1="${allowY.toFixed(1)}" x2="${lx0 + lw}" y2="${allowY.toFixed(1)}" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="6,4"/>
    <text x="${lx0 + lw - 4}" y="${(allowY - 5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="700" fill="#DC2626">允許限值 [${shared.allowableDeflectionPct.toFixed(1)}%]</text>
    ${hMinMarker}
    ${c1DefPath ? `<path d="${c1DefPath}" fill="none" stroke="#D97706" stroke-width="2.2"/>` : ''}
    ${c2DefPath ? `<path d="${c2DefPath}" fill="none" stroke="#0284C7" stroke-width="2.2"/>` : ''}
    ${
      case1.coverDepthM >= minH && case1.coverDepthM <= maxH
        ? `<circle cx="${mapLx(case1.coverDepthM).toFixed(1)}" cy="${mapLy(case1.deflectionPct).toFixed(1)}" r="4.5" fill="#D97706" stroke="#FFFFFF" stroke-width="1.5"/>`
        : ''
    }
    ${
      case2.coverDepthM >= minH && case2.coverDepthM <= maxH
        ? `<circle cx="${mapLx(case2.coverDepthM).toFixed(1)}" cy="${mapLy(case2.deflectionPct).toFixed(1)}" r="4.5" fill="#0284C7" stroke="#FFFFFF" stroke-width="1.5"/>`
        : ''
    }

    <!-- Right plot curves -->
    ${qaPath ? `<path d="${qaPath}" fill="none" stroke="#059669" stroke-width="2.2" stroke-dasharray="6,3"/>` : ''}
    ${c1PPath ? `<path d="${c1PPath}" fill="none" stroke="#D97706" stroke-width="2.2"/>` : ''}
    ${c2PPath ? `<path d="${c2PPath}" fill="none" stroke="#0284C7" stroke-width="2.2"/>` : ''}

    <!-- Unified Legend -->
    <g transform="translate(150, 342)">
      <line x1="0" y1="0" x2="22" y2="0" stroke="#D97706" stroke-width="2.5"/>
      <text x="28" y="4" font-size="10.5" fill="#334155">工況一：回填夯實 (H1=${input.coverDepth1M.toFixed(2)}m)</text>
      <line x1="230" y1="0" x2="252" y2="0" stroke="#0284C7" stroke-width="2.5"/>
      <text x="258" y="4" font-size="10.5" fill="#334155">工況二：完工通車 (H2=${input.coverDepth2M.toFixed(2)}m)</text>
      <line x1="460" y1="0" x2="482" y2="0" stroke="#059669" stroke-width="2.2" stroke-dasharray="6,3"/>
      <text x="488" y="4" font-size="10.5" fill="#334155">允許挫屈壓力 qa (AWWA M11)</text>
    </g>
  </svg>`;
}

export async function buildPipeReportCharts(
  input: BuriedPipeInput,
  result: BuriedPipeResult,
): Promise<PipeReportCharts> {
  const [crossSectionChart, sensitivityChart] = await Promise.all([
    svgStringToHiResPng(buildPipeCrossSectionSvg(input, result), {
      title: '圖 1：雙工況埋地鋼管覆土與活載重擴散剖面比較圖',
      logicalWidth: 900,
      logicalHeight: 430,
      displayWidth: 556,
      scale: 3,
      backgroundColor: '#FFFFFF',
    }),
    svgStringToHiResPng(buildPipeSensitivitySvg(input, result), {
      title: '圖 2：覆土深度敏感度曲線圖',
      logicalWidth: 900,
      logicalHeight: 370,
      displayWidth: 556,
      scale: 3,
      backgroundColor: '#FFFFFF',
    }),
  ]);
  return { crossSectionChart, sensitivityChart };
}
