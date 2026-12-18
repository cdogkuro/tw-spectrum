import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { escapeXml } from '../../../utils/hiresReportEngine';
import {
  BASE_PLATE_3D_PRESETS,
  BasePlate3DObliqueGroup,
  type BasePlate3DCamera,
  type BasePlateViewMode,
} from '../components/BasePlate3DObliqueGroup';
import {
  formatForce,
  formatMoment,
  formatStress,
  formatUnitMoment,
  KN_PER_TF,
  knToTonf,
} from '../engine/steelDesignEngine';
import type {
  ComputedSectionProps,
  SteelBasePlateResult,
  SteelConnectionResult,
  SteelDesignModel,
  SteelMemberResult,
  SteelRbsResult,
} from '../types/steel';
import {
  CONTOUR_FIELD_META,
  MIDAS_CONTOUR_COLORS,
  computeMidasLegendScale,
  formatMidasCalloutValue,
  formatMidasTick,
  getContourFieldArrayAndPeak,
  mapValueToMidasBand,
  type FemContourFieldId,
} from './midasContourScale';

export interface BasePlateReportViewOptions {
  sectionViewMode?: BasePlateViewMode;
  camera3D?: BasePlate3DCamera;
}

const FONT_SANS = "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif";
const FONT_MONO = "'JetBrains Mono', 'Consolas', 'Courier New', monospace";

const C = {
  bg: '#FFFFFF',
  cardBg: '#F8FAFC',
  panelBg: '#FFFFFF',
  border: '#CBD5E1',
  borderStrong: '#64748B',
  grid: '#E2E8F0',
  gridMinor: '#F1F5F9',
  navy: '#0F172A',
  ink: '#1E293B',
  body: '#334155',
  muted: '#64748B',
  blue: '#1D4ED8',
  blueLight: '#DBEAFE',
  blueSoft: '#EFF6FF',
  cyan: '#0284C7',
  ok: '#059669',
  okSoft: '#ECFDF5',
  warn: '#D97706',
  warnSoft: '#FFFBEB',
  ng: '#DC2626',
  ngSoft: '#FEF2F2',
  concrete: '#F1F5F9',
  concreteStroke: '#64748B',
  steelFill: '#DBEAFE',
  steelStroke: '#1E40AF',
  weld: '#EA580C',
};

const ANCHOR_STRESS_STOPS: Array<{ ratio: number; hex: string; rgb: [number, number, number] }> = [
  { ratio: 0.0, hex: '#0284c7', rgb: [2, 132, 199] },
  { ratio: 0.15, hex: '#06b6d4', rgb: [6, 182, 212] },
  { ratio: 0.3, hex: '#10b981', rgb: [16, 185, 129] },
  { ratio: 0.45, hex: '#84cc16', rgb: [132, 204, 22] },
  { ratio: 0.6, hex: '#eab308', rgb: [234, 179, 8] },
  { ratio: 0.75, hex: '#f97316', rgb: [249, 115, 22] },
  { ratio: 0.9, hex: '#ef4444', rgb: [239, 68, 68] },
  { ratio: 1.0, hex: '#be123c', rgb: [190, 18, 60] },
  { ratio: 1.25, hex: '#7e22ce', rgb: [126, 34, 206] },
];

function getStressStopStyle(ratio: number): { fill: string; textFill: string } {
  const r = Math.max(0, Number.isFinite(ratio) ? ratio : 0);
  const last = ANCHOR_STRESS_STOPS[ANCHOR_STRESS_STOPS.length - 1];
  let rgb: [number, number, number] = last.rgb;
  if (r <= ANCHOR_STRESS_STOPS[0].ratio) {
    rgb = ANCHOR_STRESS_STOPS[0].rgb;
  } else if (r < last.ratio) {
    for (let i = 0; i < ANCHOR_STRESS_STOPS.length - 1; i++) {
      const a = ANCHOR_STRESS_STOPS[i];
      const b = ANCHOR_STRESS_STOPS[i + 1];
      if (r >= a.ratio && r <= b.ratio) {
        const t = (r - a.ratio) / Math.max(b.ratio - a.ratio, 1e-6);
        rgb = [
          Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
          Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
          Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
        ];
        break;
      }
    }
  }
  const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  return {
    fill: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`,
    textFill: lum > 160 ? '#0F172A' : '#FFFFFF',
  };
}

function clusterAxisCoords(values: number[], tolMm = 2.0): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = groups[groups.length - 1];
    if (Math.abs(sorted[i] - cur[cur.length - 1]) <= tolMm) {
      cur.push(sorted[i]);
    } else {
      groups.push([sorted[i]]);
    }
  }
  return groups.map((g) => g.reduce((s, v) => s + v, 0) / g.length);
}

function computePlateIsoSegment(
  N: number,
  B: number,
  c0: number,
  cx: number,
  cy: number,
  level = 0
): { p1: { x: number; y: number }; p2: { x: number; y: number }; angleDeg: number } | null {
  const halfN = N / 2;
  const halfB = B / 2;
  const cEff = c0 - level;
  const eps = 1e-6;
  const hits: Array<{ x: number; y: number }> = [];

  if (Math.abs(cy) > 1e-12) {
    const yL = -(cEff + cx * -halfN) / cy;
    if (yL >= -halfB - eps && yL <= halfB + eps) {
      hits.push({ x: -halfN, y: Math.max(-halfB, Math.min(halfB, yL)) });
    }
    const yR = -(cEff + cx * halfN) / cy;
    if (yR >= -halfB - eps && yR <= halfB + eps) {
      hits.push({ x: halfN, y: Math.max(-halfB, Math.min(halfB, yR)) });
    }
  }
  if (Math.abs(cx) > 1e-12) {
    const xB = -(cEff + cy * -halfB) / cx;
    if (xB >= -halfN - eps && xB <= halfN + eps) {
      hits.push({ x: Math.max(-halfN, Math.min(halfN, xB)), y: -halfB });
    }
    const xT = -(cEff + cy * halfB) / cx;
    if (xT >= -halfN - eps && xT <= halfN + eps) {
      hits.push({ x: Math.max(-halfN, Math.min(halfN, xT)), y: halfB });
    }
  }

  const unique: Array<{ x: number; y: number }> = [];
  for (const h of hits) {
    if (!unique.some((u) => Math.hypot(u.x - h.x, u.y - h.y) < 1e-2)) {
      unique.push(h);
    }
  }
  if (unique.length < 2) return null;

  let p1 = unique[0];
  let p2 = unique[1];
  let bestDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const d = Math.hypot(unique[j].x - unique[i].x, unique[j].y - unique[i].y);
      if (d > bestDist) {
        bestDist = d;
        p1 = unique[i];
        p2 = unique[j];
      }
    }
  }
  if (bestDist < 1e-2) return null;

  if (p2.x < p1.x - 1e-4 || (Math.abs(p2.x - p1.x) <= 1e-4 && p2.y < p1.y)) {
    const tmp = p1;
    p1 = p2;
    p2 = tmp;
  }
  const angleDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  return { p1, p2, angleDeg };
}

function clipPlateHalfPlanePolygon(
  N: number,
  B: number,
  c0: number,
  cx: number,
  cy: number,
  sign: 1 | -1 = 1
): Array<{ x: number; y: number }> {
  const poly: Array<{ x: number; y: number }> = [
    { x: -N / 2, y: -B / 2 },
    { x: N / 2, y: -B / 2 },
    { x: N / 2, y: B / 2 },
    { x: -N / 2, y: B / 2 },
  ];
  const evalFn = (p: { x: number; y: number }) => sign * (c0 + cx * p.x + cy * p.y);
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = evalFn(a);
    const fb = evalFn(b);
    const inA = fa >= -1e-9;
    const inB = fb >= -1e-9;
    if (inA && inB) {
      out.push(b);
    } else if (inA && !inB) {
      const t = Math.max(0, Math.min(1, fa / Math.max(fa - fb, 1e-12)));
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    } else if (!inA && inB) {
      const t = Math.max(0, Math.min(1, -fa / Math.max(fb - fa, 1e-12)));
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      out.push(b);
    }
  }
  return out;
}

function renderSectionShapeSvg(
  sec: ComputedSectionProps,
  cx: number,
  cy: number,
  drawH: number,
  drawB: number,
  drawTf: number,
  drawTw: number,
  fill: string,
  stroke: string,
  innerBg = '#FFFFFF',
  strokeWidth = 1.6
): string {
  const x0 = cx - drawB / 2;
  const y0 = cy - drawH / 2;

  if (sec.category === 'BOX') {
    const iw = Math.max(drawB - 2 * drawTw, 4);
    const ih = Math.max(drawH - 2 * drawTf, 4);
    return `
      <rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${drawB.toFixed(1)}" height="${drawH.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
      <rect x="${(x0 + drawTw).toFixed(1)}" y="${(y0 + drawTf).toFixed(1)}" width="${iw.toFixed(1)}" height="${ih.toFixed(1)}" fill="${innerBg}" stroke="${stroke}" stroke-width="${(strokeWidth * 0.78).toFixed(2)}"/>
    `;
  }
  if (sec.category === 'PIPE') {
    const ro = drawH / 2;
    const ri = Math.max(ro - drawTw, 3);
    return `
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${ro.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${ri.toFixed(1)}" fill="${innerBg}" stroke="${stroke}" stroke-width="${(strokeWidth * 0.78).toFixed(2)}"/>
    `;
  }
  if (sec.category === 'C') {
    const d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} H ${(x0 + drawB).toFixed(1)} V ${(y0 + drawTf).toFixed(1)} H ${(x0 + drawTw).toFixed(1)} V ${(y0 + drawH - drawTf).toFixed(1)} H ${(x0 + drawB).toFixed(1)} V ${(y0 + drawH).toFixed(1)} H ${x0.toFixed(1)} Z`;
    return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="miter"/>`;
  }
  if (sec.category === 'L') {
    const d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} H ${(x0 + drawTw).toFixed(1)} V ${(y0 + drawH - drawTf).toFixed(1)} H ${(x0 + drawB).toFixed(1)} V ${(y0 + drawH).toFixed(1)} H ${x0.toFixed(1)} Z`;
    return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="miter"/>`;
  }
  if (sec.category === 'WT') {
    const d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} H ${(x0 + drawB).toFixed(1)} V ${(y0 + drawTf).toFixed(1)} H ${(cx + drawTw / 2).toFixed(1)} V ${(y0 + drawH).toFixed(1)} H ${(cx - drawTw / 2).toFixed(1)} V ${(y0 + drawTf).toFixed(1)} H ${x0.toFixed(1)} Z`;
    return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="miter"/>`;
  }
  // RH / BH H-Section
  const d = [
    `M ${x0.toFixed(1)} ${y0.toFixed(1)}`,
    `H ${(x0 + drawB).toFixed(1)}`,
    `V ${(y0 + drawTf).toFixed(1)}`,
    `H ${(cx + drawTw / 2).toFixed(1)}`,
    `V ${(y0 + drawH - drawTf).toFixed(1)}`,
    `H ${(x0 + drawB).toFixed(1)}`,
    `V ${(y0 + drawH).toFixed(1)}`,
    `H ${x0.toFixed(1)}`,
    `V ${(y0 + drawH - drawTf).toFixed(1)}`,
    `H ${(cx - drawTw / 2).toFixed(1)}`,
    `V ${(y0 + drawTf).toFixed(1)}`,
    `H ${x0.toFixed(1)}`,
    'Z',
  ].join(' ');
  return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="miter"/>`;
}

function drawCadHDim(
  x1: number,
  x2: number,
  y: number,
  label: string,
  refY?: number,
  color = '#475569',
  fontSize = 9.5
): string {
  const midX = (x1 + x2) / 2;
  const extLines =
    refY !== undefined
      ? `<line x1="${x1.toFixed(1)}" y1="${refY.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${(y + (y < refY ? -4 : 4)).toFixed(1)}" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>
         <line x1="${x2.toFixed(1)}" y1="${refY.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${(y + (y < refY ? -4 : 4)).toFixed(1)}" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>`
      : '';
  return `
    ${extLines}
    <line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="0.9"/>
    <line x1="${(x1 - 2.5).toFixed(1)}" y1="${(y + 2.5).toFixed(1)}" x2="${(x1 + 2.5).toFixed(1)}" y2="${(y - 2.5).toFixed(1)}" stroke="${color}" stroke-width="1.1"/>
    <line x1="${(x2 - 2.5).toFixed(1)}" y1="${(y + 2.5).toFixed(1)}" x2="${(x2 + 2.5).toFixed(1)}" y2="${(y - 2.5).toFixed(1)}" stroke="${color}" stroke-width="1.1"/>
    <rect x="${(midX - Math.max(label.length * fontSize * 0.34, 16)).toFixed(1)}" y="${(y - fontSize - 2.5).toFixed(1)}" width="${Math.max(label.length * fontSize * 0.68, 32).toFixed(1)}" height="${(fontSize + 2).toFixed(1)}" fill="#FFFFFF" fill-opacity="0.88" rx="2"/>
    <text x="${midX.toFixed(1)}" y="${(y - 3.5).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="600" fill="${C.ink}" font-family="${FONT_MONO}">${escapeXml(label)}</text>
  `;
}

function drawCadVDim(
  x: number,
  y1: number,
  y2: number,
  label: string,
  refX?: number,
  color = '#475569',
  fontSize = 9.5
): string {
  const midY = (y1 + y2) / 2;
  const extLines =
    refX !== undefined
      ? `<line x1="${refX.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(x + (x < refX ? -4 : 4)).toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>
         <line x1="${refX.toFixed(1)}" y1="${y2.toFixed(1)}" x2="${(x + (x < refX ? -4 : 4)).toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="0.7" stroke-opacity="0.6"/>`
      : '';
  return `
    ${extLines}
    <line x1="${x.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="0.9"/>
    <line x1="${(x - 2.5).toFixed(1)}" y1="${(y1 + 2.5).toFixed(1)}" x2="${(x + 2.5).toFixed(1)}" y2="${(y1 - 2.5).toFixed(1)}" stroke="${color}" stroke-width="1.1"/>
    <line x1="${(x - 2.5).toFixed(1)}" y1="${(y2 + 2.5).toFixed(1)}" x2="${(x + 2.5).toFixed(1)}" y2="${(y2 - 2.5).toFixed(1)}" stroke="${color}" stroke-width="1.1"/>
    <text x="${(x - 5).toFixed(1)}" y="${midY.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="600" fill="${C.ink}" font-family="${FONT_MONO}" transform="rotate(-90 ${(x - 5).toFixed(1)} ${midY.toFixed(1)})">${escapeXml(label)}</text>
  `;
}

// ============================================================================
// FIGURE 1: Member Cross-Section + P-Mx Interaction + LTB Buckling Curve
// ============================================================================
export function buildMemberReportSvg(
  model: SteelDesignModel,
  res: SteelMemberResult,
  figLabel = '圖 1'
): { svg: string; width: number; height: number } {
  const W = 1040;
  const H = 395;
  const scaleF = 1 / KN_PER_TF;
  const unitF = 'tonf';
  const unitM = 'tonf·m';
  const sec = res.section;

  // Panel 1: Cross-Section CAD (x: 16..270)
  const p1X = 16;
  const p1W = 248;
  const pTop = 52;
  const pH = 326;
  const secCx = p1X + p1W / 2 + 8;
  const secCy = pTop + 150;
  const maxDim = Math.max(sec.dMm, sec.bfMm, 1);
  const secScale = 148 / maxDim;
  const drawH = sec.dMm * secScale;
  const drawB = sec.bfMm * secScale;
  const drawTf = Math.max(sec.tfMm * secScale, 5);
  const drawTw = Math.max(sec.twMm * secScale, 4);
  const secX0 = secCx - drawB / 2;
  const secY0 = secCy - drawH / 2;

  // Panel 2: P-Mx Interaction Envelope (x: 278..650)
  const p2X = 278;
  const p2W = 368;
  const plot2L = p2X + 58;
  const plot2R = p2X + p2W - 18;
  const plot2T = pTop + 34;
  const plot2B = pTop + pH - 44;
  const plot2W = plot2R - plot2L;
  const plot2H = plot2B - plot2T;

  const muxUse = res.muxAmplifiedKNm ?? Math.abs(model.member.muxKNm);
  const maxM = Math.max(res.mcxKNm, muxUse * 1.18, 10) * scaleF * 1.05;
  const maxP = Math.max(res.pcKN, Math.abs(model.member.puKN) * 1.18, 10) * scaleF * 1.05;
  const sx1 = (m: number) => plot2L + (m / maxM) * plot2W;
  const sy1 = (p: number) => plot2B - (p / maxP) * plot2H;

  const pmPts = res.pmCurve
    .map((pt) => `${sx1(pt.mxKNm * scaleF).toFixed(1)},${sy1(pt.pKN * scaleF).toFixed(1)}`)
    .join(' ');
  const pmFillPts = `${plot2L.toFixed(1)},${plot2B.toFixed(1)} ${pmPts} ${plot2L.toFixed(1)},${sy1(res.pcKN * scaleF).toFixed(1)}`;
  const demX1 = sx1(muxUse * scaleF);
  const demY1 = sy1(Math.abs(model.member.puKN) * scaleF);
  const pmColor = res.pmmRatio <= 1.0 ? C.ok : C.ng;
  const p02Y = sy1(0.2 * res.pcKN * scaleF);

  // Panel 3: LTB Curve (x: 658..1024)
  const p3X = 658;
  const p3W = 366;
  const plot3L = p3X + 58;
  const plot3R = p3X + p3W - 18;
  const plot3T = pTop + 34;
  const plot3B = pTop + pH - 44;
  const plot3W = plot3R - plot3L;
  const plot3H = plot3B - plot3T;

  const maxLb = Math.max(res.ltbCurve[res.ltbCurve.length - 1]?.lbM ?? 6, model.member.lbM * 1.15, 1);
  const maxMc =
    Math.max(...res.ltbCurve.map((p) => p.mcKNm), muxUse * 1.18, 10) * scaleF * 1.08;
  const sx2 = (lb: number) => plot3L + (Math.min(lb, maxLb) / maxLb) * plot3W;
  const sy2 = (mc: number) => plot3B - (mc / maxMc) * plot3H;

  const ltbPts = res.ltbCurve
    .map((p) => `${sx2(p.lbM).toFixed(1)},${sy2(p.mcKNm * scaleF).toFixed(1)}`)
    .join(' ');
  const ltbAreaPts = `${plot3L.toFixed(1)},${plot3B.toFixed(1)} ${ltbPts} ${sx2(res.ltbCurve[res.ltbCurve.length - 1]?.lbM ?? maxLb).toFixed(1)},${plot3B.toFixed(1)}`;
  const lpX = sx2(res.lpM);
  const lrX = sx2(res.lrM);
  const demX2 = sx2(model.member.lbM);
  const demY2 = sy2(muxUse * scaleF);
  const capY2 = sy2(res.mcxKNm * scaleF);
  const flexColor = res.flexXRatio <= 1.0 ? C.ok : C.ng;

  const gridTicks = [0.25, 0.5, 0.75, 1.0];
  const pmGridSvg = gridTicks
    .map((f) => {
      const gy = plot2B - plot2H * f;
      const gx = plot2L + plot2W * f;
      return `
        <line x1="${plot2L}" y1="${gy.toFixed(1)}" x2="${plot2R}" y2="${gy.toFixed(1)}" stroke="${C.grid}" stroke-width="0.8"/>
        <line x1="${gx.toFixed(1)}" y1="${plot2T}" x2="${gx.toFixed(1)}" y2="${plot2B}" stroke="${C.grid}" stroke-width="0.8"/>
        <text x="${plot2L - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">${(maxP * f).toFixed(0)}</text>
        <text x="${gx.toFixed(1)}" y="${plot2B + 13}" text-anchor="middle" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">${(maxM * f).toFixed(0)}</text>
      `;
    })
    .join('');

  const ltbGridSvg = gridTicks
    .map((f) => {
      const gy = plot3B - plot3H * f;
      const gx = plot3L + plot3W * f;
      return `
        <line x1="${plot3L}" y1="${gy.toFixed(1)}" x2="${plot3R}" y2="${gy.toFixed(1)}" stroke="${C.grid}" stroke-width="0.8"/>
        <line x1="${gx.toFixed(1)}" y1="${plot3T}" x2="${gx.toFixed(1)}" y2="${plot3B}" stroke="${C.grid}" stroke-width="0.8"/>
        <text x="${plot3L - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">${(maxMc * f).toFixed(0)}</text>
        <text x="${gx.toFixed(1)}" y="${plot3B + 13}" text-anchor="middle" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">${(maxLb * f).toFixed(1)}</text>
      `;
    })
    .join('');

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="pmFillGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2563EB" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.04"/>
    </linearGradient>
    <linearGradient id="ltbFillGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1D4ED8" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#1D4ED8" stop-opacity="0.02"/>
    </linearGradient>
    <pattern id="steelHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="6" stroke="#1D4ED8" stroke-width="0.6" stroke-opacity="0.22"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="8" fill="${C.cardBg}" stroke="${C.border}" stroke-width="1"/>

  <!-- Top Banner -->
  <rect x="6" y="6" width="${W - 12}" height="36" rx="8" fill="${C.navy}"/>
  <rect x="6" y="34" width="${W - 12}" height="8" fill="${C.navy}"/>
  <text x="20" y="29" font-size="13" font-weight="700" fill="#FFFFFF" font-family="${FONT_SANS}">
    ${escapeXml(`${figLabel}　鋼構構件斷面詳圖、P-Mx 壓彎互制包絡圖與 LTB 側向扭轉挫屈曲線`)}
  </text>
  <text x="${W - 20}" y="29" text-anchor="end" font-size="11.5" font-weight="700" fill="${res.overallPass ? '#6EE7B7' : '#FCA5A5'}" font-family="${FONT_MONO}">
    ${escapeXml(`${sec.name} (${res.material.id} · ${model.designMethod})  |  PMM = ${res.pmmRatio.toFixed(3)} ${res.overallPass ? 'PASS' : 'NG'}`)}
  </text>

  <!-- Panel 1: Cross-Section -->
  <rect x="${p1X}" y="${pTop}" width="${p1W}" height="${pH}" rx="6" fill="${C.panelBg}" stroke="${C.border}" stroke-width="0.9"/>
  <text x="${p1X + 12}" y="${pTop + 20}" font-size="11" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">(a) 斷面幾何詳圖</text>
  <text x="${p1X + p1W - 10}" y="${pTop + 20}" text-anchor="end" font-size="9.5" font-weight="600" fill="${C.blue}" font-family="${FONT_MONO}">${escapeXml(sec.category)}</text>

  <!-- Centerlines -->
  <line x1="${p1X + 24}" y1="${secCy}" x2="${p1X + p1W - 16}" y2="${secCy}" stroke="#94A3B8" stroke-dasharray="6 3 2 3" stroke-width="0.8"/>
  <line x1="${secCx}" y1="${pTop + 34}" x2="${secCx}" y2="${pTop + 244}" stroke="#94A3B8" stroke-dasharray="6 3 2 3" stroke-width="0.8"/>
  <text x="${p1X + p1W - 18}" y="${secCy - 5}" text-anchor="end" font-size="9" font-weight="700" fill="${C.muted}" font-family="${FONT_MONO}">X</text>
  <text x="${secCx + 5}" y="${pTop + 44}" font-size="9" font-weight="700" fill="${C.muted}" font-family="${FONT_MONO}">Y</text>

  ${renderSectionShapeSvg(sec, secCx, secCy, drawH, drawB, drawTf, drawTw, C.steelFill, C.steelStroke, '#FFFFFF', 1.7)}
  ${renderSectionShapeSvg(sec, secCx, secCy, drawH, drawB, drawTf, drawTw, 'url(#steelHatch)', 'none', 'none', 0)}

  ${drawCadHDim(secX0, secX0 + drawB, secY0 - 15, `B=${sec.bfMm}mm`, secY0, '#475569', 9)}
  ${drawCadVDim(secX0 - 14, secY0, secY0 + drawH, `H=${sec.dMm}mm`, secX0, '#475569', 9)}

  <!-- Section Property Mini Card -->
  <rect x="${p1X + 10}" y="${pTop + 250}" width="${p1W - 20}" height="66" rx="4" fill="#F8FAFC" stroke="${C.border}" stroke-width="0.8"/>
  <text x="${p1X + 18}" y="${pTop + 266}" font-size="9" font-weight="600" fill="${C.ink}" font-family="${FONT_MONO}">
    ${escapeXml(sec.category === 'BOX' || sec.category === 'PIPE' || sec.category === 'L' ? `t=${sec.twMm}mm  W=${sec.weightKgPerM.toFixed(1)} kg/m` : `tw=${sec.twMm}  tf=${sec.tfMm}mm  W=${sec.weightKgPerM.toFixed(1)}kg/m`)}
  </text>
  <text x="${p1X + 18}" y="${pTop + 281}" font-size="8.8" fill="${C.body}" font-family="${FONT_MONO}">
    ${escapeXml(`Ag=${(sec.areaMm2 / 100).toFixed(1)}cm²  rx=${(sec.rxMm / 10).toFixed(1)}  ry=${(sec.ryMm / 10).toFixed(1)}cm`)}
  </text>
  <text x="${p1X + 18}" y="${pTop + 296}" font-size="8.8" fill="${C.body}" font-family="${FONT_MONO}">
    ${escapeXml(`Zx=${(sec.zxMm3 / 1e3).toFixed(0)}cm³  Zy=${(sec.zyMm3 / 1e3).toFixed(0)}cm³`)}
  </text>
  <text x="${p1X + 18}" y="${pTop + 310}" font-size="8.5" fill="${C.blue}" font-family="${FONT_SANS}">
    ${escapeXml(`翼板:${res.flangeClass} · 腹板:${res.webClass}`)}
  </text>

  <!-- Panel 2: P-Mx Interaction -->
  <rect x="${p2X}" y="${pTop}" width="${p2W}" height="${pH}" rx="6" fill="${C.panelBg}" stroke="${C.border}" stroke-width="0.9"/>
  <text x="${p2X + 12}" y="${pTop + 20}" font-size="11" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">
    ${escapeXml(`(b) P-Mx 壓彎互制包絡圖 (${res.pmmFormula})`)}
  </text>
  <text x="${p2X + p2W - 12}" y="${pTop + 20}" text-anchor="end" font-size="10" font-weight="700" fill="${pmColor}" font-family="${FONT_MONO}">
    PMM=${res.pmmRatio.toFixed(3)}
  </text>

  <rect x="${plot2L}" y="${plot2T}" width="${plot2W}" height="${plot2H}" fill="#FFFFFF" stroke="${C.borderStrong}" stroke-width="1"/>
  ${pmGridSvg}
  <!-- Pr/Pc = 0.2 inflection line -->
  <line x1="${plot2L}" y1="${p02Y.toFixed(1)}" x2="${plot2R}" y2="${p02Y.toFixed(1)}" stroke="#94A3B8" stroke-dasharray="4 3" stroke-width="0.9"/>
  <text x="${plot2R - 4}" y="${(p02Y - 4).toFixed(1)}" text-anchor="end" font-size="8" fill="${C.muted}" font-family="${FONT_MONO}">Pr/Pc=0.20</text>

  <polygon points="${pmFillPts}" fill="url(#pmFillGrad)"/>
  <polyline points="${pmPts}" fill="none" stroke="${C.blue}" stroke-width="2.4" stroke-linejoin="round"/>
  <!-- Intercept dots -->
  <circle cx="${plot2L}" cy="${sy1(res.pcKN * scaleF).toFixed(1)}" r="3.2" fill="${C.blue}"/>
  <circle cx="${sx1(res.mcxKNm * scaleF).toFixed(1)}" cy="${plot2B}" r="3.2" fill="${C.blue}"/>
  <text x="${plot2L + 6}" y="${(sy1(res.pcKN * scaleF) + 11).toFixed(1)}" font-size="8.2" font-weight="600" fill="${C.blue}" font-family="${FONT_MONO}">Pc=${(res.pcKN * scaleF).toFixed(0)}</text>
  <text x="${(sx1(res.mcxKNm * scaleF) - 4).toFixed(1)}" y="${plot2B - 6}" text-anchor="end" font-size="8.2" font-weight="600" fill="${C.blue}" font-family="${FONT_MONO}">Mcx=${(res.mcxKNm * scaleF).toFixed(0)}</text>

  <!-- Demand vector & point -->
  <line x1="${plot2L}" y1="${plot2B}" x2="${demX1.toFixed(1)}" y2="${demY1.toFixed(1)}" stroke="${pmColor}" stroke-dasharray="5 3" stroke-width="1.5"/>
  <circle cx="${demX1.toFixed(1)}" cy="${demY1.toFixed(1)}" r="6" fill="${pmColor}" fill-opacity="0.22"/>
  <circle cx="${demX1.toFixed(1)}" cy="${demY1.toFixed(1)}" r="4.2" fill="${pmColor}" stroke="#FFFFFF" stroke-width="1.4"/>
  <text x="${Math.min(demX1 + 8, plot2R - 72).toFixed(1)}" y="${Math.max(demY1 - 8, plot2T + 12).toFixed(1)}" font-size="8.5" font-weight="700" fill="${pmColor}" font-family="${FONT_MONO}">
    ${escapeXml(`(${(muxUse * scaleF).toFixed(0)}, ${(Math.abs(model.member.puKN) * scaleF).toFixed(0)})`)}
  </text>

  <text x="${plot2L - 6}" y="${plot2B + 3}" text-anchor="end" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">0</text>
  <text x="${(plot2L + plot2R) / 2}" y="${pTop + pH - 12}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${C.body}" font-family="${FONT_SANS}">
    ${escapeXml(`強軸設計彎矩 Mrx (${unitM})`)}
  </text>
  <text x="${p2X + 16}" y="${(plot2T + plot2B) / 2}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${C.body}" font-family="${FONT_SANS}" transform="rotate(-90 ${p2X + 16} ${(plot2T + plot2B) / 2})">
    ${escapeXml(`設計軸力 |Pr| (${unitF})`)}
  </text>

  <!-- Panel 3: LTB Curve -->
  <rect x="${p3X}" y="${pTop}" width="${p3W}" height="${pH}" rx="6" fill="${C.panelBg}" stroke="${C.border}" stroke-width="0.9"/>
  <text x="${p3X + 12}" y="${pTop + 20}" font-size="11" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">
    ${escapeXml(`(c) LTB 側向扭轉挫屈曲線 (Cb=${(res.effectiveCb ?? model.member.cb).toFixed(2)})`)}
  </text>
  <text x="${p3X + p3W - 12}" y="${pTop + 20}" text-anchor="end" font-size="9.5" font-weight="700" fill="${flexColor}" font-family="${FONT_MONO}">
    ${escapeXml(res.ltbZone)}
  </text>

  <!-- Zone background bands -->
  <rect x="${plot3L}" y="${plot3T}" width="${Math.max(lpX - plot3L, 0).toFixed(1)}" height="${plot3H}" fill="#ECFDF5" fill-opacity="0.7"/>
  <rect x="${lpX.toFixed(1)}" y="${plot3T}" width="${Math.max(lrX - lpX, 0).toFixed(1)}" height="${plot3H}" fill="#FFFBEB" fill-opacity="0.7"/>
  <rect x="${lrX.toFixed(1)}" y="${plot3T}" width="${Math.max(plot3R - lrX, 0).toFixed(1)}" height="${plot3H}" fill="#FEF2F2" fill-opacity="0.45"/>

  <rect x="${plot3L}" y="${plot3T}" width="${plot3W}" height="${plot3H}" fill="none" stroke="${C.borderStrong}" stroke-width="1"/>
  ${ltbGridSvg}

  <!-- Lp & Lr Markers -->
  <line x1="${lpX.toFixed(1)}" y1="${plot3T}" x2="${lpX.toFixed(1)}" y2="${plot3B}" stroke="${C.ok}" stroke-dasharray="4 3" stroke-width="1.2"/>
  <text x="${Math.min(lpX + 4, plot3R - 52).toFixed(1)}" y="${plot3T + 13}" font-size="8.5" font-weight="700" fill="${C.ok}" font-family="${FONT_MONO}">Lp=${res.lpM.toFixed(2)}m</text>
  ${
    res.lrM < maxLb * 0.98
      ? `<line x1="${lrX.toFixed(1)}" y1="${plot3T}" x2="${lrX.toFixed(1)}" y2="${plot3B}" stroke="${C.warn}" stroke-dasharray="4 3" stroke-width="1.2"/>
         <text x="${Math.min(lrX + 4, plot3R - 52).toFixed(1)}" y="${plot3T + 26}" font-size="8.5" font-weight="700" fill="${C.warn}" font-family="${FONT_MONO}">Lr=${res.lrM.toFixed(2)}m</text>`
      : ''
  }

  <polygon points="${ltbAreaPts}" fill="url(#ltbFillGrad)"/>
  <polyline points="${ltbPts}" fill="none" stroke="${C.blue}" stroke-width="2.4" stroke-linejoin="round"/>

  <!-- Current Lb vertical guide, capacity & demand -->
  <line x1="${demX2.toFixed(1)}" y1="${capY2.toFixed(1)}" x2="${demX2.toFixed(1)}" y2="${plot3B}" stroke="#475569" stroke-dasharray="3 2" stroke-width="1.1"/>
  <circle cx="${demX2.toFixed(1)}" cy="${capY2.toFixed(1)}" r="3.8" fill="${C.blue}" stroke="#FFFFFF" stroke-width="1.2"/>
  <circle cx="${demX2.toFixed(1)}" cy="${demY2.toFixed(1)}" r="6" fill="${flexColor}" fill-opacity="0.22"/>
  <circle cx="${demX2.toFixed(1)}" cy="${demY2.toFixed(1)}" r="4.2" fill="${flexColor}" stroke="#FFFFFF" stroke-width="1.4"/>
  <text x="${Math.min(demX2 + 6, plot3R - 86).toFixed(1)}" y="${Math.max(capY2 - 6, plot3T + 38).toFixed(1)}" font-size="8.2" font-weight="700" fill="${C.blue}" font-family="${FONT_MONO}">
    Mcx=${(res.mcxKNm * scaleF).toFixed(0)}
  </text>
  <text x="${Math.min(demX2 + 6, plot3R - 86).toFixed(1)}" y="${Math.min(demY2 + 13, plot3B - 6).toFixed(1)}" font-size="8.2" font-weight="700" fill="${flexColor}" font-family="${FONT_MONO}">
    Lb=${model.member.lbM.toFixed(2)}m
  </text>

  <text x="${plot3L - 6}" y="${plot3B + 3}" text-anchor="end" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">0</text>
  <text x="${(plot3L + plot3R) / 2}" y="${pTop + pH - 12}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${C.body}" font-family="${FONT_SANS}">
    無側撐長度 Lb (m)
  </text>
  <text x="${p3X + 16}" y="${(plot3T + plot3B) / 2}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${C.body}" font-family="${FONT_SANS}" transform="rotate(-90 ${p3X + 16} ${(plot3T + plot3B) / 2})">
    ${escapeXml(`強軸設計彎矩 Mcx (${unitM})`)}
  </text>
</svg>`.trim();

  return { svg, width: W, height: H };
}

// ============================================================================
// FIGURE 2: Beam-Column Moment Connection (RBS / WUF-W) Elevation + Cutout Plan
// ============================================================================
export function buildRbsReportSvg(
  model: SteelDesignModel,
  res: SteelRbsResult,
  figLabel = '圖 1'
): { svg: string; width: number; height: number } {
  const W = 1040;
  const H = 420;
  const input = model.rbs;
  const unit = model.unitSystem;
  const isRbs = input.connectionType === 'RBS';

  // Elevation panel (top)
  const colX = 118;
  const colW = 136;
  const colTop = 58;
  const colBot = 266;
  const beamY = 96;
  const beamH = 136;
  const flgH = 16;
  const beamStartX = colX + colW;
  const beamEndX = 768;

  const scaleX = 0.42;
  const aPx = Math.min(Math.max(input.rbsAMm * scaleX, 42), 118);
  const bPx = Math.min(Math.max(input.rbsBMm * scaleX, 110), 255);
  const shPx = aPx + bPx / 2;

  // Plan view (bottom)
  const planY = 304;
  const planH = 74;
  const cutDepthPx = isRbs
    ? Math.min(Math.max((input.rbsCMm / Math.max(res.beamSection.bfMm, 1)) * planH * 1.35, 10), 24)
    : 0;

  // Web bolts
  const boltCountShow = Math.min(Math.max(input.webBoltCount, 2), 8);
  const webBoltsSvg =
    input.webConnType === 'BOLTED'
      ? Array.from({ length: boltCountShow })
          .map((_, i) => {
            const span = beamH - 2 * flgH - 34;
            const by =
              beamY + flgH + 17 + (boltCountShow > 1 ? (span * i) / (boltCountShow - 1) : span / 2);
            return `<circle cx="${beamStartX + 24}" cy="${by.toFixed(1)}" r="4.2" fill="#1E293B" stroke="#FFFFFF" stroke-width="1"/>`;
          })
          .join('')
      : `<line x1="${beamStartX + 4}" y1="${beamY + flgH + 8}" x2="${beamStartX + 4}" y2="${beamY + beamH - flgH - 8}" stroke="${C.weld}" stroke-width="3.2"/>`;

  // Top flange plan cutout path
  const planPath = isRbs
    ? [
        `M ${beamStartX} ${planY}`,
        `L ${beamStartX + aPx} ${planY}`,
        `Q ${(beamStartX + aPx + bPx / 2).toFixed(1)} ${(planY + cutDepthPx * 1.9).toFixed(1)} ${(beamStartX + aPx + bPx).toFixed(1)} ${planY}`,
        `L ${beamEndX} ${planY}`,
        `L ${beamEndX} ${planY + planH}`,
        `L ${(beamStartX + aPx + bPx).toFixed(1)} ${planY + planH}`,
        `Q ${(beamStartX + aPx + bPx / 2).toFixed(1)} ${(planY + planH - cutDepthPx * 1.9).toFixed(1)} ${beamStartX + aPx} ${planY + planH}`,
        `L ${beamStartX} ${planY + planH}`,
        'Z',
      ].join(' ')
    : `M ${beamStartX} ${planY} H ${beamEndX} V ${planY + planH} H ${beamStartX} Z`;

  // Right KPI Summary Card (x: 790..1024)
  const cardX = 790;
  const cardW = 232;
  const metrics = [
    { label: '強柱弱梁 SCWB', val: `${res.scwbRatio.toFixed(3)}`, sub: '≥ 1.00 (§13.4.3)', ok: res.scwbOk },
    { label: '接頭區剪力 PZ', val: `D/C ${res.pzRatio.toFixed(3)}`, sub: `Vu=${formatForce(res.pzDemandVuKN, unit, 0)}`, ok: res.pzRatio <= 1.0 },
    { label: '柱面彎矩 Mf/φMpe', val: `${res.columnFaceRatio.toFixed(3)}`, sub: `Mf=${formatMoment(res.mfKNm, unit, 0)}`, ok: res.columnFaceRatio <= 1.0 },
    { label: '梁腹板抗剪接合', val: `D/C ${res.webConnRatio.toFixed(3)}`, sub: `${input.webConnType === 'CJP' ? 'CJP 全滲透焊' : `${input.webBoltCount}-M${input.webBoltDiaMm}`}`, ok: res.webConnRatio <= 1.0 },
    { label: '連續板厚度 tcp', val: `${input.continuityPlateThicknessMm} mm`, sub: `需求 ≥ ${res.minContinuityPlateMm.toFixed(1)} mm`, ok: res.continuityPlateOk },
  ];

  const metricsSvg = metrics
    .map((m, i) => {
      const my = 66 + i * 66;
      const accent = m.ok ? C.ok : C.ng;
      const bg = m.ok ? C.okSoft : C.ngSoft;
      return `
        <rect x="${cardX}" y="${my}" width="${cardW}" height="56" rx="6" fill="${bg}" stroke="${accent}" stroke-opacity="0.45" stroke-width="1"/>
        <rect x="${cardX}" y="${my + 8}" width="3.5" height="40" rx="1.5" fill="${accent}"/>
        <text x="${cardX + 12}" y="${my + 18}" font-size="9.5" font-weight="700" fill="${C.body}" font-family="${FONT_SANS}">${escapeXml(m.label)}</text>
        <text x="${cardX + cardW - 10}" y="${my + 22}" text-anchor="end" font-size="12" font-weight="700" fill="${accent}" font-family="${FONT_MONO}">${escapeXml(m.val)}</text>
        <text x="${cardX + 12}" y="${my + 42}" font-size="8.8" fill="${C.muted}" font-family="${FONT_MONO}">${escapeXml(m.sub)}</text>
      `;
    })
    .join('');

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <pattern id="pzHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#0284C7" stroke-width="0.9" stroke-opacity="0.35"/>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="8" fill="${C.cardBg}" stroke="${C.border}" stroke-width="1"/>

  <!-- Banner -->
  <rect x="6" y="6" width="${W - 12}" height="36" rx="8" fill="${C.navy}"/>
  <rect x="6" y="34" width="${W - 12}" height="8" fill="${C.navy}"/>
  <text x="20" y="29" font-size="13" font-weight="700" fill="#FFFFFF" font-family="${FONT_SANS}">
    ${escapeXml(isRbs ? `${figLabel}　RBS 削骨式梁柱抗彎剛接工程詳圖（立面圖＋上翼板俯視圖）` : `${figLabel}　WUF-W 梁柱全滲透焊接剛接工程詳圖（立面圖＋上翼板俯視圖）`)}
  </text>
  <text x="${W - 20}" y="29" text-anchor="end" font-size="11.5" font-weight="700" fill="${res.overallPass ? '#6EE7B7' : '#FCA5A5'}" font-family="${FONT_MONO}">
    ${escapeXml(`梁 ${res.beamSection.name} / 柱 ${res.colSection.name}  |  ${res.overallPass ? 'PASS' : 'NG'}`)}
  </text>

  <!-- Main Drawing Frame -->
  <rect x="16" y="50" width="764" height="354" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>

  <!-- Section labels -->
  <text x="28" y="72" font-size="10.5" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">(a) 梁柱接頭立面圖</text>
  <text x="28" y="292" font-size="10.5" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">(b) 梁上翼板俯視圖</text>
  <line x1="26" y1="274" x2="770" y2="274" stroke="${C.grid}" stroke-dasharray="5 4" stroke-width="1"/>

  <!-- Column Elevation -->
  <rect x="${colX}" y="${colTop}" width="${colW}" height="${colBot - colTop}" fill="${C.steelFill}" stroke="${C.steelStroke}" stroke-width="1.8"/>
  <rect x="${colX + 15}" y="${colTop}" width="${colW - 30}" height="${colBot - colTop}" fill="#EFF6FF" stroke="${C.steelStroke}" stroke-width="1"/>
  <!-- Panel Zone hatching -->
  <rect x="${colX + 15}" y="${beamY + flgH}" width="${colW - 30}" height="${beamH - 2 * flgH}" fill="url(#pzHatch)"/>
  <!-- Continuity plates -->
  <rect x="${colX + 15}" y="${beamY}" width="${colW - 30}" height="${flgH}" fill="#93C5FD" stroke="${C.blue}" stroke-width="1.3"/>
  <rect x="${colX + 15}" y="${beamY + beamH - flgH}" width="${colW - 30}" height="${flgH}" fill="#93C5FD" stroke="${C.blue}" stroke-width="1.3"/>
  <text x="${colX + colW / 2}" y="${beamY + beamH / 2 - 4}" text-anchor="middle" font-size="10" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">Panel Zone</text>
  <text x="${colX + colW / 2}" y="${beamY + beamH / 2 + 11}" text-anchor="middle" font-size="8.8" fill="${C.blue}" font-family="${FONT_MONO}">
    ${escapeXml(input.doublerPlateThicknessMm > 0 ? `tdp=${input.doublerPlateThicknessMm}mm` : `tcp=${input.continuityPlateThicknessMm}mm`)}
  </text>
  <text x="${colX + colW / 2}" y="${colTop + 18}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">${escapeXml(res.colSection.name)}</text>
  <text x="${colX + colW / 2}" y="${colTop + 31}" text-anchor="middle" font-size="8.5" fill="${C.muted}" font-family="${FONT_MONO}">${escapeXml(res.colMaterial.id)}</text>

  <!-- Beam Elevation -->
  <rect x="${beamStartX}" y="${beamY}" width="${beamEndX - beamStartX}" height="${beamH}" fill="#EFF6FF" stroke="${C.steelStroke}" stroke-width="1.4"/>
  <rect x="${beamStartX}" y="${beamY}" width="${beamEndX - beamStartX}" height="${flgH}" fill="${C.steelFill}" stroke="${C.steelStroke}" stroke-width="1.7"/>
  <rect x="${beamStartX}" y="${beamY + beamH - flgH}" width="${beamEndX - beamStartX}" height="${flgH}" fill="${C.steelFill}" stroke="${C.steelStroke}" stroke-width="1.7"/>

  <!-- CJP Flange Welds -->
  <polygon points="${beamStartX},${beamY} ${beamStartX + 12},${beamY} ${beamStartX},${beamY + flgH}" fill="${C.weld}"/>
  <polygon points="${beamStartX},${beamY + beamH} ${beamStartX + 12},${beamY + beamH} ${beamStartX},${beamY + beamH - flgH}" fill="${C.weld}"/>
  <text x="${beamStartX + 16}" y="${beamY - 6}" font-size="8.5" font-weight="700" fill="${C.weld}" font-family="${FONT_MONO}">CJP 全滲透焊</text>

  <!-- Web Shear Connection -->
  <rect x="${beamStartX}" y="${beamY + flgH + 10}" width="44" height="${beamH - 2 * flgH - 20}" fill="#DBEAFE" fill-opacity="0.7" stroke="${C.blue}" stroke-width="1.2"/>
  ${webBoltsSvg}

  <!-- RBS Plastic Hinge Zone -->
  ${
    isRbs
      ? `
    <rect x="${(beamStartX + aPx).toFixed(1)}" y="${beamY - 2}" width="${bPx.toFixed(1)}" height="${beamH + 4}" fill="#FEF3C7" fill-opacity="0.32" stroke="${C.warn}" stroke-dasharray="5 3" stroke-width="1.5"/>
    <line x1="${(beamStartX + shPx).toFixed(1)}" y1="${beamY - 24}" x2="${(beamStartX + shPx).toFixed(1)}" y2="${beamY + beamH + 22}" stroke="${C.warn}" stroke-dasharray="6 3 2 3" stroke-width="1.5"/>
    <circle cx="${(beamStartX + shPx).toFixed(1)}" cy="${beamY + beamH / 2}" r="7" fill="${C.warn}" fill-opacity="0.22" stroke="${C.warn}" stroke-width="1.4"/>
    <text x="${(beamStartX + shPx).toFixed(1)}" y="${beamY - 29}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${C.warn}" font-family="${FONT_MONO}">
      ${escapeXml(`塑鉸中心 sh=${res.shMm.toFixed(0)}mm · Mpr=${formatMoment(res.mprKNm, unit, 0)}`)}
    </text>
    ${drawCadHDim(beamStartX, beamStartX + aPx, beamY + beamH + 22, `a=${input.rbsAMm}`, beamY + beamH, '#475569', 8.8)}
    ${drawCadHDim(beamStartX + aPx, beamStartX + aPx + bPx, beamY + beamH + 22, `b=${input.rbsBMm}`, beamY + beamH, '#475569', 8.8)}
  `
      : ''
  }

  <text x="${beamEndX - 10}" y="${beamY + beamH / 2 - 4}" text-anchor="end" font-size="10.5" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">${escapeXml(res.beamSection.name)}</text>
  <text x="${beamEndX - 10}" y="${beamY + beamH / 2 + 12}" text-anchor="end" font-size="9" fill="${C.muted}" font-family="${FONT_MONO}">
    ${escapeXml(`${res.beamMaterial.id} · Lclear=${input.beamClearSpanM.toFixed(1)}m · ${input.jointSide === 'interior' ? '雙側內柱' : '單側外柱'}`)}
  </text>

  <!-- Plan View (Bottom) -->
  <rect x="${colX}" y="${planY - 8}" width="${colW}" height="${planH + 16}" fill="${C.steelFill}" stroke="${C.steelStroke}" stroke-width="1.5"/>
  <text x="${colX + colW / 2}" y="${planY + planH / 2 + 4}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">Column</text>

  <path d="${planPath}" fill="${C.steelFill}" stroke="${C.steelStroke}" stroke-width="1.7"/>
  <!-- Beam centerline -->
  <line x1="${colX}" y1="${planY + planH / 2}" x2="${beamEndX}" y2="${planY + planH / 2}" stroke="#94A3B8" stroke-dasharray="6 3 2 3" stroke-width="0.9"/>

  ${
    isRbs
      ? `
    <line x1="${(beamStartX + shPx).toFixed(1)}" y1="${planY - 6}" x2="${(beamStartX + shPx).toFixed(1)}" y2="${planY + planH + 6}" stroke="${C.warn}" stroke-dasharray="4 3" stroke-width="1.2"/>
    <text x="${(beamStartX + shPx).toFixed(1)}" y="${planY + planH / 2 + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${C.warn}" font-family="${FONT_MONO}">
      ${escapeXml(`R=${res.cutRadiusMm.toFixed(0)}mm · c=${input.rbsCMm}mm`)}
    </text>
    <text x="${beamEndX - 10}" y="${planY + planH / 2 + 3.5}" text-anchor="end" font-size="8.8" fill="${C.body}" font-family="${FONT_MONO}">
      ${escapeXml(`bf=${res.beamSection.bfMm}mm → bf,RBS=${(res.beamSection.bfMm - 2 * input.rbsCMm).toFixed(0)}mm`)}
    </text>
    ${drawCadHDim(beamStartX, beamStartX + aPx, planY + planH + 17, `a=${input.rbsAMm}`, planY + planH, '#475569', 8.5)}
    ${drawCadHDim(beamStartX + aPx, beamStartX + aPx + bPx, planY + planH + 17, `b=${input.rbsBMm}`, planY + planH, '#475569', 8.5)}
  `
      : `
    <text x="${(beamStartX + beamEndX) / 2}" y="${planY + planH / 2 + 4}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${C.body}" font-family="${FONT_MONO}">
      ${escapeXml(`全寬翼板 WUF-W · bf = ${res.beamSection.bfMm} mm · tf = ${res.beamSection.tfMm} mm`)}
    </text>
  `
  }

  <!-- Right Metrics Column -->
  ${metricsSvg}
</svg>`.trim();

  return { svg, width: W, height: H };
}

// ============================================================================
// FIGURE 3: Shear Tab, Eccentric High-Strength Bolt Group & Fillet Weld Detail
// ============================================================================
export function buildConnectionReportSvg(
  model: SteelDesignModel,
  res: SteelConnectionResult,
  figLabel = '圖 1'
): { svg: string; width: number; height: number } {
  const W = 1040;
  const H = 435;
  const input = model.connection;
  const unit = model.unitSystem;

  // Drawing canvas: x 20..680, y 52..415
  const drawAreaX = 24;
  const drawAreaW = 650;
  const drawAreaY = 52;
  const drawAreaH = 366;

  const pW = Math.max(res.plateWidthMm, 120);
  const pH = Math.max(res.plateHeightMm, 120);
  const scale = Math.min(270 / pW, 235 / pH);
  const drawPW = pW * scale;
  const drawPH = pH * scale;

  const colW = 64;
  const plateLeft = drawAreaX + 125;
  const plateRight = plateLeft + drawPW;
  const plateCy = drawAreaY + drawAreaH / 2 + 4;
  const plateTop = plateCy - drawPH / 2;
  const plateBottom = plateCy + drawPH / 2;

  const toSvgX = (plateXMm: number) => plateLeft + plateXMm * scale;
  const toSvgY = (plateYMm: number) => plateCy - plateYMm * scale;

  const cgX = toSvgX(res.centroidXMm);
  const cgY = toSvgY(res.centroidYMm);
  const loadX = Math.min(cgX + input.eccentricityMm * scale, drawAreaX + drawAreaW - 46);

  // Weld strip
  const weldDrawLen = Math.min(input.weldLengthMm * scale, drawPH);
  const weldTop = plateCy - weldDrawLen / 2;

  // Max resultant for arrow scaling
  const maxR = Math.max(...res.boltForces.map((b) => b.resultantKN), 1);
  const boltR = Math.min(Math.max((input.boltDiaMm * scale) / 2, 7.5), 13.5);

  const boltsSvg = res.boltForces
    .map((b, idx) => {
      const bx = toSvgX(b.plateXMm);
      const by = toSvgY(b.plateYMm);
      const st = getStressStopStyle(b.utilization);
      const arrowLen = (b.resultantKN / maxR) * 34;
      const vxNorm = b.resultantKN > 1e-6 ? b.vxKN / b.resultantKN : 0;
      const vyNorm = b.resultantKN > 1e-6 ? -b.vyKN / b.resultantKN : 0; // SVG y down, bolt vy up+
      const ax2 = bx + vxNorm * (boltR + arrowLen);
      const ay2 = by + vyNorm * (boltR + arrowLen);
      return `
        <line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${ax2.toFixed(1)}" y2="${ay2.toFixed(1)}" stroke="${st.fill}" stroke-width="1.8" marker-end="url(#boltVecArrow)"/>
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${(boltR + 2.2).toFixed(1)}" fill="none" stroke="${st.fill}" stroke-opacity="0.35" stroke-width="1.2"/>
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${boltR.toFixed(1)}" fill="${st.fill}" stroke="#0F172A" stroke-width="1.1"/>
        <text x="${bx.toFixed(1)}" y="${(by + 3.2).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="700" fill="${st.textFill}" font-family="${FONT_MONO}">${idx + 1}</text>
      `;
    })
    .join('');

  // CAD dimension chains for X and Y
  const uniqueX = clusterAxisCoords(res.boltForces.map((b) => b.plateXMm), 2.0);
  const xStops = [0, ...uniqueX, pW];
  const hChainSvg = xStops
    .slice(0, -1)
    .map((v, i) => {
      const seg = xStops[i + 1] - v;
      if (seg < 2) return '';
      return drawCadHDim(
        plateLeft + v * scale,
        plateLeft + xStops[i + 1] * scale,
        plateBottom + 20,
        `${Math.round(seg)}`,
        plateBottom,
        '#475569',
        8.5
      );
    })
    .join('');

  const uniqueYFromTop = clusterAxisCoords(
    res.boltForces.map((b) => pH / 2 - b.plateYMm),
    2.0
  );
  const yStops = [0, ...uniqueYFromTop, pH];
  const vChainSvg = yStops
    .slice(0, -1)
    .map((v, i) => {
      const seg = yStops[i + 1] - v;
      if (seg < 2) return '';
      return drawCadVDim(
        plateLeft - colW - 14,
        plateTop + v * scale,
        plateTop + yStops[i + 1] * scale,
        `${Math.round(seg)}`,
        plateLeft - colW,
        '#475569',
        8.3
      );
    })
    .join('');

  // Right Panel: Engineering Summary + Colorbar (x: 690..1024)
  const sideX = 690;
  const sideW = 334;
  const stopStopsSvg = ANCHOR_STRESS_STOPS.map(
    (s) => `<stop offset="${Math.min(100, (s.ratio / 1.25) * 100).toFixed(1)}%" stop-color="${s.hex}"/>`
  ).join('');

  const summaryRows = [
    ['螺栓群形心 CG', `(${res.centroidXMm.toFixed(1)}, ${res.centroidYMm.toFixed(1)}) mm`],
    ['極慣性矩 Σr²', `${(res.sumR2Mm2 / 100).toFixed(1)} cm²`],
    ['最不利單栓剪力 Rmax', `${formatForce(res.maxBoltShearKN, unit)}`],
    ['單栓有效承載 φRn,eff', `${formatForce(res.phiRnBoltEffKN, unit)}`],
    ['單栓拉剪互制比', `${res.boltInteractionRatio.toFixed(3)} ${res.boltInteractionRatio <= 1 ? 'OK' : 'NG'}`],
    ['接合板控制強度', `${formatForce(Math.min(res.plateGrossShearCapKN, res.plateNetShearCapKN, res.blockShearCapKN), unit)}`],
    ['角焊道設計強度 φRw', `${formatForce(res.weldCapKN, unit)} (D/C ${res.weldRatio.toFixed(3)})`],
    ['孔距／邊距幾何檢核', `D/C ${res.geomRatio.toFixed(3)} ${res.geometryOk ? 'OK' : 'NG'}`],
  ];

  const summarySvg = summaryRows
    .map(([k, v], i) => {
      const ry = 132 + i * 31;
      return `
        <rect x="${sideX + 10}" y="${ry}" width="${sideW - 20}" height="26" rx="4" fill="${i % 2 === 0 ? '#F8FAFC' : '#FFFFFF'}" stroke="${C.grid}" stroke-width="0.7"/>
        <text x="${sideX + 18}" y="${ry + 16.5}" font-size="9.2" font-weight="600" fill="${C.body}" font-family="${FONT_SANS}">${escapeXml(k)}</text>
        <text x="${sideX + sideW - 18}" y="${ry + 16.5}" text-anchor="end" font-size="9.5" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">${escapeXml(v)}</text>
      `;
    })
    .join('');

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <marker id="forceArrowRed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="${C.ng}"/>
    </marker>
    <marker id="forceArrowBlue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="${C.blue}"/>
    </marker>
    <marker id="boltVecArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#334155"/>
    </marker>
    <linearGradient id="boltDcBar" x1="0" y1="0" x2="1" y2="0">${stopStopsSvg}</linearGradient>
    <pattern id="colHatchConn" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#64748B" stroke-width="0.8" stroke-opacity="0.35"/>
    </pattern>
  </defs>

  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="8" fill="${C.cardBg}" stroke="${C.border}" stroke-width="1"/>

  <!-- Banner -->
  <rect x="6" y="6" width="${W - 12}" height="36" rx="8" fill="${C.navy}"/>
  <rect x="6" y="34" width="${W - 12}" height="8" fill="${C.navy}"/>
  <text x="20" y="29" font-size="13" font-weight="700" fill="#FFFFFF" font-family="${FONT_SANS}">
    ${escapeXml(`${figLabel}　剪力接合板、偏心高強度螺栓群向量受力與角焊道工程詳圖`)}
  </text>
  <text x="${W - 20}" y="29" text-anchor="end" font-size="11.5" font-weight="700" fill="${res.overallPass ? '#6EE7B7' : '#FCA5A5'}" font-family="${FONT_MONO}">
    ${escapeXml(`${res.totalBolts}-M${input.boltDiaMm} ${res.boltGrade.id} · PL ${pW}×${pH}×${input.plateThicknessMm}  |  D/C=${res.governingRatio.toFixed(3)} ${res.overallPass ? 'PASS' : 'NG'}`)}
  </text>

  <!-- Left Drawing Area -->
  <rect x="${drawAreaX}" y="${drawAreaY}" width="${drawAreaW}" height="${drawAreaH}" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>

  <!-- Support Column -->
  <rect x="${plateLeft - colW}" y="${plateTop - 32}" width="${colW}" height="${drawPH + 64}" fill="#E2E8F0" stroke="${C.borderStrong}" stroke-width="1.5"/>
  <rect x="${plateLeft - colW}" y="${plateTop - 32}" width="${colW}" height="${drawPH + 64}" fill="url(#colHatchConn)"/>
  <text x="${plateLeft - colW / 2}" y="${plateTop - 14}" text-anchor="middle" font-size="9" font-weight="700" fill="${C.body}" font-family="${FONT_SANS}">支承鋼柱</text>

  <!-- Shear Tab Plate -->
  <rect x="${plateLeft}" y="${plateTop}" width="${drawPW}" height="${drawPH}" fill="#EFF6FF" stroke="${C.steelStroke}" stroke-width="1.8"/>

  <!-- Fillet Weld Strip -->
  <rect x="${plateLeft - 5}" y="${weldTop.toFixed(1)}" width="9" height="${weldDrawLen.toFixed(1)}" fill="${C.weld}" fill-opacity="0.88" stroke="#9A3412" stroke-width="0.9"/>
  <text x="${plateLeft - 8}" y="${(weldTop - 6).toFixed(1)}" text-anchor="end" font-size="8.8" font-weight="700" fill="${C.weld}" font-family="${FONT_MONO}">
    ${escapeXml(`焊腳 w=${input.weldLegMm}×${input.weldSides}面`)}
  </text>

  <!-- CG Crosshair -->
  <line x1="${(cgX - 10).toFixed(1)}" y1="${cgY.toFixed(1)}" x2="${(cgX + 10).toFixed(1)}" y2="${cgY.toFixed(1)}" stroke="${C.cyan}" stroke-width="1.3"/>
  <line x1="${cgX.toFixed(1)}" y1="${(cgY - 10).toFixed(1)}" x2="${cgX.toFixed(1)}" y2="${(cgY + 10).toFixed(1)}" stroke="${C.cyan}" stroke-width="1.3"/>
  <circle cx="${cgX.toFixed(1)}" cy="${cgY.toFixed(1)}" r="3.2" fill="#FFFFFF" stroke="${C.cyan}" stroke-width="1.4"/>
  <text x="${(cgX + 6).toFixed(1)}" y="${(cgY - 6).toFixed(1)}" font-size="8.5" font-weight="700" fill="${C.cyan}" font-family="${FONT_MONO}">CG</text>

  <!-- Eccentric Load Vu + Nu -->
  <line x1="${loadX.toFixed(1)}" y1="${(plateTop - 22).toFixed(1)}" x2="${loadX.toFixed(1)}" y2="${(plateTop + 42).toFixed(1)}" stroke="${C.ng}" stroke-width="2.6" marker-end="url(#forceArrowRed)"/>
  <text x="${(loadX + 6).toFixed(1)}" y="${(plateTop - 10).toFixed(1)}" font-size="9.5" font-weight="700" fill="${C.ng}" font-family="${FONT_MONO}">
    ${escapeXml(`Vu=${formatForce(input.vuKN, unit, 0)}`)}
  </text>
  ${
    input.nuKN > 0.01
      ? `<line x1="${plateRight + 8}" y1="${plateCy.toFixed(1)}" x2="${(plateRight + 62).toFixed(1)}" y2="${plateCy.toFixed(1)}" stroke="${C.blue}" stroke-width="2.4" marker-end="url(#forceArrowBlue)"/>
         <text x="${plateRight + 12}" y="${(plateCy - 8).toFixed(1)}" font-size="9.2" font-weight="700" fill="${C.blue}" font-family="${FONT_MONO}">${escapeXml(`Nu=${formatForce(input.nuKN, unit, 0)}`)}</text>`
      : ''
  }
  ${
    input.eccentricityMm > 0
      ? drawCadHDim(cgX, loadX, plateTop - 28, `ex=${input.eccentricityMm}mm`, cgY, C.ng, 8.8)
      : ''
  }

  <!-- Bolts + Resultant Vectors -->
  ${boltsSvg}

  <!-- CAD Dimensions -->
  ${hChainSvg}
  ${drawCadHDim(plateLeft, plateRight, plateBottom + 42, `W=${pW} mm (t=${input.plateThicknessMm}mm)`, plateBottom + 20, C.navy, 9.2)}
  ${vChainSvg}
  ${drawCadVDim(drawAreaX + 20, plateTop, plateBottom, `H=${pH} mm`, plateLeft - colW - 14, C.navy, 9.2)}

  <!-- Right Panel -->
  <rect x="${sideX}" y="${drawAreaY}" width="${sideW}" height="${drawAreaH}" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>
  <text x="${sideX + 12}" y="${drawAreaY + 20}" font-size="10.5" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">螺栓群受力圖例與設計摘要</text>

  <!-- 9-stop D/C Colorbar -->
  <text x="${sideX + 12}" y="${drawAreaY + 38}" font-size="8.8" font-weight="600" fill="${C.body}" font-family="${FONT_SANS}">單栓剪力利用率 (D/C 色階)</text>
  <rect x="${sideX + 12}" y="${drawAreaY + 45}" width="${sideW - 24}" height="12" rx="3" fill="url(#boltDcBar)" stroke="${C.border}" stroke-width="0.8"/>
  <text x="${sideX + 12}" y="${drawAreaY + 69}" font-size="8" fill="${C.muted}" font-family="${FONT_MONO}">0.00</text>
  <text x="${(sideX + sideW * 0.42).toFixed(1)}" y="${drawAreaY + 69}" text-anchor="middle" font-size="8" fill="${C.muted}" font-family="${FONT_MONO}">0.50</text>
  <text x="${(sideX + sideW * 0.8).toFixed(1)}" y="${drawAreaY + 69}" text-anchor="middle" font-size="8" font-weight="700" fill="${C.ng}" font-family="${FONT_MONO}">1.00</text>
  <text x="${sideX + sideW - 12}" y="${drawAreaY + 69}" text-anchor="end" font-size="8" fill="#7E22CE" font-family="${FONT_MONO}">1.25+</text>

  ${summarySvg}
</svg>`.trim();

  return { svg, width: W, height: H };
}

// ============================================================================
// FIGURE 4: Column Base Plate Plan (Inclined N.A. + Stress Contour) & Elevation
// ============================================================================
export function buildBasePlateReportSvg(
  model: SteelDesignModel,
  res: SteelBasePlateResult,
  figLabel = '圖 1',
  viewOptions?: BasePlateReportViewOptions
): { svg: string; width: number; height: number } {
  const W = 1040;
  const H = 505;
  const input = model.baseplate;
  const unit = model.unitSystem;
  const ch17 = res.concreteCh17;
  const is3DView = viewOptions?.sectionViewMode === '3d';
  const activeCamera3D: BasePlate3DCamera = viewOptions?.camera3D ?? {
    yawDeg: BASE_PLATE_3D_PRESETS[0].yawDeg,
    pitchDeg: BASE_PLATE_3D_PRESETS[0].pitchDeg,
  };

  const plateN = Math.max(input.plateNMm, 1);
  const plateB = Math.max(input.plateBMm, 1);
  const pedN = Math.max(input.pedestalNMm, plateN);
  const pedB = Math.max(input.pedestalBMm, plateB);
  const pedH = ch17.pedestalHeightMm;

  // Left Panel: Plan View (x: 16..556, y: 50..438)
  const p1X = 16;
  const p1W = 540;
  const pTop = 50;
  const pH = 388;

  const planCx = p1X + 278;
  const planCy = pTop + 198;
  const pScale = 196 / Math.max(plateN, plateB);
  const drawN = plateN * pScale;
  const drawB = plateB * pScale;
  const plateLeft = planCx - drawN / 2;
  const plateRight = planCx + drawN / 2;
  const plateTop = planCy - drawB / 2;
  const plateBottom = planCy + drawB / 2;

  const pedMarginX =
    pedN <= plateN + 1 ? 0 : Math.min(Math.max(((pedN - plateN) / 2) * pScale, 18), 44);
  const pedMarginY =
    pedB <= plateB + 1 ? 0 : Math.min(Math.max(((pedB - plateB) / 2) * pScale, 18), 40);
  const pedLeft = plateLeft - pedMarginX;
  const pedRight = plateRight + pedMarginX;
  const pedTop = plateTop - pedMarginY;
  const pedBottom = plateBottom + pedMarginY;

  const toPlanX = (xMm: number) => planCx + xMm * pScale;
  const toPlanY = (yMm: number) => planCy - yMm * pScale;

  // Compute contact stress plane & inclined neutral axis
  const c0 = res.bearingPlaneC0;
  const cx = res.bearingPlaneCx;
  const cy = res.bearingPlaneCy;
  const gradMag = Math.hypot(cx, cy);

  const corners = [
    { x: -plateN / 2, y: -plateB / 2 },
    { x: plateN / 2, y: -plateB / 2 },
    { x: plateN / 2, y: plateB / 2 },
    { x: -plateN / 2, y: plateB / 2 },
  ];
  const cornerVals = corners.map((pt) => c0 + cx * pt.x + cy * pt.y);
  const sMax = Math.max(...cornerVals, 0);
  const sMin = Math.min(...cornerVals, 0);
  const hasComp = sMax > 1e-4;
  const hasTens = sMin < -1e-4;

  // Gradient unit vector in SVG coordinates (+x right, -y up in math -> SVG y down)
  let compPolySvg = '';
  let tensPolySvg = '';
  let gradDefsSvg = '';
  let naLineSvg = '';
  let isoLinesSvg = '';

  const overBearing = res.bearingRatio > 1.0;

  if (gradMag > 1e-9) {
    const ux = cx / gradMag;
    const uy = cy / gradMag;
    const compPoly = clipPlateHalfPlanePolygon(plateN, plateB, c0, cx, cy, 1);
    const tensPoly = clipPlateHalfPlanePolygon(plateN, plateB, c0, cx, cy, -1);

    // Compute gradient endpoints in SVG coords along stress gradient direction
    const evalCoord = (sTarget: number) => {
      // Point along gradient passing through origin: p = ((sTarget - c0)/gradMag) * (ux, uy)
      const dist = (sTarget - c0) / gradMag;
      return { x: toPlanX(dist * ux), y: toPlanY(dist * uy) };
    };

    if (hasComp && compPoly.length >= 3) {
      const p0 = evalCoord(0);
      const p1 = evalCoord(Math.max(sMax, 1e-3));
      gradDefsSvg += `
        <linearGradient id="bpCompGrad" gradientUnits="userSpaceOnUse" x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}" x2="${p1.x.toFixed(1)}" y2="${p1.y.toFixed(1)}">
          <stop offset="0%" stop-color="#D1FAE5" stop-opacity="0.88"/>
          <stop offset="28%" stop-color="#4ADE80" stop-opacity="0.85"/>
          <stop offset="56%" stop-color="#FACC15" stop-opacity="0.88"/>
          <stop offset="80%" stop-color="#FB923C" stop-opacity="0.90"/>
          <stop offset="100%" stop-color="${overBearing ? '#B91C1C' : '#EF4444'}" stop-opacity="0.92"/>
        </linearGradient>
      `;
      const pts = compPoly.map((p) => `${toPlanX(p.x).toFixed(1)},${toPlanY(p.y).toFixed(1)}`).join(' ');
      compPolySvg = `<polygon points="${pts}" fill="url(#bpCompGrad)"/>`;
    }

    if (hasTens && tensPoly.length >= 3) {
      const p0 = evalCoord(0);
      const p1 = evalCoord(Math.min(sMin, -1e-3));
      gradDefsSvg += `
        <linearGradient id="bpTensGrad" gradientUnits="userSpaceOnUse" x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}" x2="${p1.x.toFixed(1)}" y2="${p1.y.toFixed(1)}">
          <stop offset="0%" stop-color="#DBEAFE" stop-opacity="0.88"/>
          <stop offset="35%" stop-color="#7DD3FC" stop-opacity="0.86"/>
          <stop offset="70%" stop-color="#3B82F6" stop-opacity="0.88"/>
          <stop offset="100%" stop-color="#1D4ED8" stop-opacity="0.90"/>
        </linearGradient>
      `;
      const pts = tensPoly.map((p) => `${toPlanX(p.x).toFixed(1)},${toPlanY(p.y).toFixed(1)}`).join(' ');
      tensPolySvg = `<polygon points="${pts}" fill="url(#bpTensGrad)"/>`;
    }

    // Iso-stress contour lines (25%, 50%, 75% of compression & tension)
    const levels = [
      ...(hasComp ? [0.25 * sMax, 0.5 * sMax, 0.75 * sMax] : []),
      ...(hasTens ? [0.33 * sMin, 0.67 * sMin] : []),
    ];
    isoLinesSvg = levels
      .map((lv) => {
        const seg = computePlateIsoSegment(plateN, plateB, c0, cx, cy, lv);
        if (!seg) return '';
        return `<line x1="${toPlanX(seg.p1.x).toFixed(1)}" y1="${toPlanY(seg.p1.y).toFixed(1)}" x2="${toPlanX(seg.p2.x).toFixed(1)}" y2="${toPlanY(seg.p2.y).toFixed(1)}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="0.9" stroke-dasharray="3 3"/>`;
      })
      .join('');

    // Neutral axis (level = 0)
    const naSeg = computePlateIsoSegment(plateN, plateB, c0, cx, cy, 0);
    if (naSeg) {
      const x1 = toPlanX(naSeg.p1.x);
      const y1 = toPlanY(naSeg.p1.y);
      const x2 = toPlanX(naSeg.p2.x);
      const y2 = toPlanY(naSeg.p2.y);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      naLineSvg = `
        <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0F172A" stroke-width="2.2" stroke-dasharray="6 3"/>
        <rect x="${(mx - 24).toFixed(1)}" y="${(my - 9).toFixed(1)}" width="48" height="16" rx="3" fill="#0F172A" fill-opacity="0.88"/>
        <text x="${mx.toFixed(1)}" y="${(my + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#FFFFFF" font-family="${FONT_MONO}">N.A.</text>
      `;
    }
  } else if (hasComp) {
    // Uniform pure compression
    compPolySvg = `<rect x="${plateLeft.toFixed(1)}" y="${plateTop.toFixed(1)}" width="${drawN.toFixed(1)}" height="${drawB.toFixed(1)}" fill="${overBearing ? '#FCA5A5' : '#86EFAC'}" fill-opacity="0.72"/>`;
  } else if (hasTens) {
    tensPolySvg = `<rect x="${plateLeft.toFixed(1)}" y="${plateTop.toFixed(1)}" width="${drawN.toFixed(1)}" height="${drawB.toFixed(1)}" fill="#93C5FD" fill-opacity="0.72"/>`;
  }

  // Column profile on base plate (with X / Y orientation)
  const colSec = res.colSection;
  const isRotY = res.columnOrientation === 'Y';
  const colD = colSec.dMm * pScale;
  const colBf = colSec.bfMm * pScale;
  const colTf = Math.min(Math.max(colSec.tfMm * pScale, 2.8), colD * 0.4);
  const colTw = Math.min(Math.max(colSec.twMm * pScale, 2.4), colBf * 0.4);
  const colShapeSvg = `
    <g transform="${!isRotY ? `rotate(90 ${planCx.toFixed(1)} ${planCy.toFixed(1)})` : ''}">
      ${renderSectionShapeSvg(colSec, planCx, planCy, colD, colBf, colTf, colTw, '#1E293B', '#FFFFFF', '#E2E8F0', 1.4)}
    </g>
  `;

  // Anchor bolts on Plan
  const anchorR = Math.min(Math.max((input.anchorDiaMm * pScale) / 2, 7.2), 11.5);
  const anchorsPlanSvg = res.anchorForces
    .map((af, idx) => {
      const ax = toPlanX(af.xMm);
      const ay = toPlanY(af.yMm);
      const st = getStressStopStyle(af.steelInteractionRatio);
      return `
        <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="${(anchorR + 2.2).toFixed(1)}" fill="#FFFFFF" fill-opacity="0.92"/>
        <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="${anchorR.toFixed(1)}" fill="${st.fill}" stroke="#0F172A" stroke-width="1.2"/>
        <text x="${ax.toFixed(1)}" y="${(ay + 3).toFixed(1)}" text-anchor="middle" font-size="7.8" font-weight="700" fill="${st.textFill}" font-family="${FONT_MONO}">${idx + 1}</text>
      `;
    })
    .join('');

  // Plan CAD Dimension Chains
  const xFromLeft = clusterAxisCoords(res.anchors.map((a) => a.xMm + plateN / 2), 2.0);
  const hStops = [0, ...xFromLeft, plateN];
  const hPlanChain =
    hStops.length <= 7
      ? hStops
          .slice(0, -1)
          .map((v, i) => {
            const seg = hStops[i + 1] - v;
            if (seg < 2) return '';
            return drawCadHDim(
              plateLeft + v * pScale,
              plateLeft + hStops[i + 1] * pScale,
              pedBottom + 18,
              `${Math.round(seg)}`,
              plateBottom,
              '#475569',
              8
            );
          })
          .join('')
      : '';

  const yFromTop = clusterAxisCoords(res.anchors.map((a) => plateB / 2 - a.yMm), 2.0);
  const vStops = [0, ...yFromTop, plateB];
  const vPlanChain =
    vStops.length <= 7
      ? vStops
          .slice(0, -1)
          .map((v, i) => {
            const seg = vStops[i + 1] - v;
            if (seg < 2) return '';
            return drawCadVDim(
              pedLeft - 14,
              plateTop + v * pScale,
              plateTop + vStops[i + 1] * pScale,
              `${Math.round(seg)}`,
              plateLeft,
              '#475569',
              8
            );
          })
          .join('')
      : '';

  // Right Panel: X-Z Elevation View (x: 568..1024, y: 50..438)
  const p2X = 568;
  const p2W = 456;
  const elevCx = p2X + 228;
  const eScale = Math.min(260 / pedN, 120 / Math.max(pedH, 300));
  const ePedW = Math.min(Math.max(pedN * eScale, 210), 330);
  const ePlateW = Math.max(ePedW * (plateN / pedN), 140);
  const ePedH = Math.min(Math.max(pedH * eScale, 114), 156);
  const ePlateH = Math.min(Math.max(input.plateThicknessMm * 0.28, 10), 17);
  const groutMm = res.groutThicknessMm;
  const eGroutH = groutMm > 0 ? Math.min(Math.max(groutMm * 0.22, 10), 16) : 0;
  const pedDeltaX = Math.max(pedN - plateN, 1);
  const pedDeltaY = Math.max(pedB - plateB, 1);
  const groutFracX = Math.min(Math.max((res.groutNMm - plateN) / pedDeltaX, 0), 1);
  const groutFracY = Math.min(Math.max((res.groutBMm - plateB) / pedDeltaY, 0), 1);
  const a2FracX = Math.min(Math.max((res.a2NMm - plateN) / pedDeltaX, 0), 1);
  const a2FracY = Math.min(Math.max((res.a2BMm - plateB) / pedDeltaY, 0), 1);

  // Plan view A1 (non-shrink grout contact face) & A2 (Fig. R22.8.3.2 1:2 frustum, 45° corners)
  const a1PlanMx = pedMarginX * groutFracX;
  const a1PlanMy = pedMarginY * groutFracY;
  const a1Left = plateLeft - a1PlanMx;
  const a1Right = plateRight + a1PlanMx;
  const a1Top = plateTop - a1PlanMy;
  const a1Bottom = plateBottom + a1PlanMy;

  const a2PlanMx = pedMarginX * a2FracX;
  const a2PlanMy = pedMarginY * a2FracY;
  const a2Left = plateLeft - a2PlanMx;
  const a2Right = plateRight + a2PlanMx;
  const a2Top = plateTop - a2PlanMy;
  const a2Bottom = plateBottom + a2PlanMy;

  const planA1A2Svg = `
    ${
      res.a2SpreadMm > 1 && (a2PlanMx > 1 || a2PlanMy > 1)
        ? `
          <rect x="${a2Left.toFixed(1)}" y="${a2Top.toFixed(1)}" width="${(a2Right - a2Left).toFixed(1)}" height="${(a2Bottom - a2Top).toFixed(1)}" fill="#D97706" fill-opacity="0.08" stroke="#92400E" stroke-width="1.0" stroke-dasharray="4 3"/>
          <line x1="${plateLeft.toFixed(1)}" y1="${plateTop.toFixed(1)}" x2="${a2Left.toFixed(1)}" y2="${a2Top.toFixed(1)}" stroke="#92400E" stroke-width="0.9" stroke-dasharray="3 2"/>
          <line x1="${plateRight.toFixed(1)}" y1="${plateTop.toFixed(1)}" x2="${a2Right.toFixed(1)}" y2="${a2Top.toFixed(1)}" stroke="#92400E" stroke-width="0.9" stroke-dasharray="3 2"/>
          <line x1="${plateLeft.toFixed(1)}" y1="${plateBottom.toFixed(1)}" x2="${a2Left.toFixed(1)}" y2="${a2Bottom.toFixed(1)}" stroke="#92400E" stroke-width="0.9" stroke-dasharray="3 2"/>
          <line x1="${plateRight.toFixed(1)}" y1="${plateBottom.toFixed(1)}" x2="${a2Right.toFixed(1)}" y2="${a2Bottom.toFixed(1)}" stroke="#92400E" stroke-width="0.9" stroke-dasharray="3 2"/>
        `
        : ''
    }
    ${
      groutMm > 0 && (a1PlanMx > 1 || a1PlanMy > 1)
        ? `<rect x="${a1Left.toFixed(1)}" y="${a1Top.toFixed(1)}" width="${(a1Right - a1Left).toFixed(1)}" height="${(a1Bottom - a1Top).toFixed(1)}" fill="#FEF3C7" fill-opacity="0.45" stroke="#B45309" stroke-width="1.2" stroke-dasharray="3 2"/>`
        : ''
    }
  `;

  const eGroutBevel =
    eGroutH > 0
      ? Math.min(
          Math.max(((ePedW - ePlateW) / 2) * groutFracX, res.groutNMm > plateN + 1 ? 4 : 0),
          Math.max((ePedW - ePlateW) / 2, 0)
        )
      : 0;
  const eA2Bevel = Math.min(((ePedW - ePlateW) / 2) * a2FracX, Math.max((ePedW - ePlateW) / 2, 0));

  const ePlateTop = pTop + 118;
  const ePlateBot = ePlateTop + ePlateH;
  const ePedTop = ePlateBot + eGroutH;
  const ePedBot = ePedTop + ePedH;
  const eColW = Math.min(Math.max((isRotY ? colSec.bfMm : colSec.dMm) * (ePlateW / plateN), 44), ePlateW * 0.72);
  const eHefPx = Math.min(Math.max((ch17.hefEffectiveMm / Math.max(pedH, 1)) * ePedH, 48), ePedH - 18);
  const eA2DepthPx = Math.min(
    Math.max(((res.a2SpreadMm / 2) / Math.max(pedH, 1)) * ePedH, res.a2SpreadMm > 1 ? 14 : 0),
    ePedH - 6
  );

  // Bearing stress block along X (evaluate along y=0 centerline)
  const sLeftX = Math.max(0, c0 + cx * (-plateN / 2));
  const sRightX = Math.max(0, c0 + cx * (plateN / 2));
  const sPeakX = Math.max(sLeftX, sRightX, res.bearingStressMpa, 0.1);
  const stressBaseY = ePedBot + 48;
  const maxStressBarH = 34;

  // Sample 24 points along plate X for exact linear bearing profile
  const stressPts: string[] = [];
  const ePlateLeft = elevCx - ePlateW / 2;
  const ePlateRight = elevCx + ePlateW / 2;
  stressPts.push(`${ePlateLeft.toFixed(1)},${stressBaseY.toFixed(1)}`);
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const xMm = -plateN / 2 + t * plateN;
    const q = Math.max(0, c0 + cx * xMm);
    const px = ePlateLeft + t * ePlateW;
    const py = stressBaseY - (q / sPeakX) * maxStressBarH;
    stressPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }
  stressPts.push(`${ePlateRight.toFixed(1)},${stressBaseY.toFixed(1)}`);

  // Anchors in X-Z Elevation (project unique X coords)
  const uniqueAnchorX = clusterAxisCoords(res.anchors.map((a) => a.xMm), 4.0);
  const elevAnchorsSvg = uniqueAnchorX
    .map((xMm) => {
      const ax = elevCx + (xMm / plateN) * ePlateW;
      const rodBot = ePedTop + eHefPx;
      return `
        <line x1="${ax.toFixed(1)}" y1="${(ePlateTop - 10).toFixed(1)}" x2="${ax.toFixed(1)}" y2="${rodBot.toFixed(1)}" stroke="#0F172A" stroke-width="2.6"/>
        <rect x="${(ax - 5).toFixed(1)}" y="${(ePlateTop - 12).toFixed(1)}" width="10" height="5" fill="#475569" stroke="#0F172A" stroke-width="0.7"/>
        <rect x="${(ax - 6).toFixed(1)}" y="${(rodBot - 4).toFixed(1)}" width="12" height="5" fill="#0F172A"/>
      `;
    })
    .join('');

  // Shear lug if applicable (starts at base plate soffit and passes through grout layer into RC pedestal)
  const shearLugSvg = ch17.shearLugApplicable
    ? `<rect x="${(elevCx - 7).toFixed(1)}" y="${ePlateBot.toFixed(1)}" width="14" height="${(eGroutH + Math.min(44, Math.max(20, ((input.shearLugDepthMm ?? 120) / Math.max(pedH, 1)) * ePedH))).toFixed(1)}" fill="#1E40AF" stroke="#0F172A" stroke-width="1"/>`
    : '';

  // Colorbar stops for bottom legend
  const anchorStopsSvg = ANCHOR_STRESS_STOPS.map(
    (s) => `<stop offset="${Math.min(100, (s.ratio / 1.25) * 100).toFixed(1)}%" stop-color="${s.hex}"/>`
  ).join('');

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    ${gradDefsSvg}
    <linearGradient id="bpDivBar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#1D4ED8"/>
      <stop offset="22%" stop-color="#60A5FA"/>
      <stop offset="47%" stop-color="#DBEAFE"/>
      <stop offset="50%" stop-color="#0F172A"/>
      <stop offset="53%" stop-color="#D1FAE5"/>
      <stop offset="70%" stop-color="#4ADE80"/>
      <stop offset="84%" stop-color="#FACC15"/>
      <stop offset="93%" stop-color="#FB923C"/>
      <stop offset="100%" stop-color="#EF4444"/>
    </linearGradient>
    <linearGradient id="bpAnchorBar" x1="0" y1="0" x2="1" y2="0">${anchorStopsSvg}</linearGradient>
    <pattern id="concHatchBp" width="10" height="10" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="3" r="0.8" fill="#64748B" fill-opacity="0.45"/>
      <circle cx="7" cy="8" r="0.7" fill="#64748B" fill-opacity="0.45"/>
      <path d="M 6 2 L 8 3 L 7 4.5 Z" fill="#94A3B8" fill-opacity="0.4"/>
    </pattern>
    <pattern id="groutHatchBp" width="8" height="6" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="0.85" fill="#B45309" fill-opacity="0.45"/>
      <circle cx="6" cy="4.5" r="0.75" fill="#92400E" fill-opacity="0.42"/>
      <circle cx="5.2" cy="1.4" r="0.55" fill="#D97706" fill-opacity="0.35"/>
    </pattern>
    <marker id="bpArrowNavy" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#1D4ED8"/>
    </marker>
    <marker id="bpArrowRed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626"/>
    </marker>
  </defs>

  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="8" fill="${C.cardBg}" stroke="${C.border}" stroke-width="1"/>

  <!-- Banner -->
  <rect x="6" y="6" width="${W - 12}" height="36" rx="8" fill="${C.navy}"/>
  <rect x="6" y="34" width="${W - 12}" height="8" fill="${C.navy}"/>
  <text x="20" y="29" font-size="13" font-weight="700" fill="#FFFFFF" font-family="${FONT_SANS}">
    ${escapeXml(`${figLabel}　柱底板及錨栓雙向線性接觸應力分佈、傾斜中性軸與配置圖（平面圖＋${is3DView ? '3D 斜視圖' : 'X-Z 剖面圖'}）`)}
  </text>
  <text x="${W - 20}" y="29" text-anchor="end" font-size="11" font-weight="700" fill="${res.overallPass ? '#6EE7B7' : '#FCA5A5'}" font-family="${FONT_MONO}">
    ${escapeXml(`${plateN}×${plateB}×${input.plateThicknessMm}mm · ${res.totalAnchorCount}-M${input.anchorDiaMm} · tp,req=${res.tpReqMm.toFixed(1)}mm | ${res.overallPass ? 'PASS' : 'NG'}`)}
  </text>

  <!-- LEFT PANEL: PLAN VIEW -->
  <rect x="${p1X}" y="${pTop}" width="${p1W}" height="${pH}" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>
  <text x="${p1X + 12}" y="${pTop + 20}" font-size="10.5" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">
    ${escapeXml(`(a) 柱底板與基礎平面圖（右手定則 +X→ +Y↑ +Z⊙ · 鋼柱 ${res.columnOrientation} 向）`)}
  </text>
  <text x="${p1X + p1W - 10}" y="${pTop + 20}" text-anchor="end" font-size="9" font-weight="700" fill="${C.blue}" font-family="${FONT_MONO}">
    ${escapeXml(`受壓面積 ${(res.compressionAreaRatio * 100).toFixed(0)}%`)}
  </text>

  <!-- Right-hand-rule Axis Triad (top-left of plan) -->
  <g transform="translate(${p1X + 34}, ${pTop + 62})">
    <line x1="0" y1="0" x2="26" y2="0" stroke="#1D4ED8" stroke-width="1.6" marker-end="url(#bpArrowNavy)"/>
    <line x1="0" y1="0" x2="0" y2="-24" stroke="#1D4ED8" stroke-width="1.6" marker-end="url(#bpArrowNavy)"/>
    <circle cx="0" cy="0" r="4" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="1.2"/>
    <circle cx="0" cy="0" r="1.4" fill="#1D4ED8"/>
    <text x="29" y="3" font-size="8.5" font-weight="700" fill="#1D4ED8" font-family="${FONT_MONO}">+X</text>
    <text x="-5" y="-27" font-size="8.5" font-weight="700" fill="#1D4ED8" font-family="${FONT_MONO}">+Y</text>
    <text x="-12" y="13" font-size="7.5" fill="${C.muted}" font-family="${FONT_MONO}">+Z⊙</text>
  </g>

  <!-- RC Pedestal Outer Frame -->
  <rect x="${pedLeft.toFixed(1)}" y="${pedTop.toFixed(1)}" width="${(pedRight - pedLeft).toFixed(1)}" height="${(pedBottom - pedTop).toFixed(1)}" fill="${C.concrete}" stroke="${C.concreteStroke}" stroke-width="1.4"/>
  <rect x="${pedLeft.toFixed(1)}" y="${pedTop.toFixed(1)}" width="${(pedRight - pedLeft).toFixed(1)}" height="${(pedBottom - pedTop).toFixed(1)}" fill="url(#concHatchBp)"/>
  <!-- Non-shrink grout contact face A1 & Fig. R22.8.3.2 1:2 frustum A2 -->
  ${planA1A2Svg}

  <!-- Base Plate Stress Contours (Diverging Compression C+ / Tension T-) -->
  <rect x="${plateLeft.toFixed(1)}" y="${plateTop.toFixed(1)}" width="${drawN.toFixed(1)}" height="${drawB.toFixed(1)}" fill="#F8FAFC"/>
  ${compPolySvg}
  ${tensPolySvg}
  ${isoLinesSvg}
  ${naLineSvg}
  <rect x="${plateLeft.toFixed(1)}" y="${plateTop.toFixed(1)}" width="${drawN.toFixed(1)}" height="${drawB.toFixed(1)}" fill="none" stroke="${C.navy}" stroke-width="1.8"/>

  <!-- Column Profile & Anchors -->
  ${colShapeSvg}
  ${anchorsPlanSvg}

  <!-- CAD Dimensions on Plan -->
  ${hPlanChain}
  ${drawCadHDim(plateLeft, plateRight, pedBottom + 38, `N=${plateN} mm`, plateBottom, C.navy, 9)}
  ${drawCadHDim(pedLeft, pedRight, pedTop - 16, `RC 基座 N2=${pedN} × B2=${pedB} mm (A1=${plateN}×${plateB})`, pedTop, C.muted, 8.4)}
  ${vPlanChain}
  ${drawCadVDim(pedLeft - 38, plateTop, plateBottom, `B=${plateB} mm`, plateLeft, C.navy, 9)}

  <!-- Load Callout Strip inside Plan bottom-right -->
  <text x="${p1X + 12}" y="${pTop + pH - 10}" font-size="8.6" font-weight="600" fill="${C.body}" font-family="${FONT_MONO}">
    ${escapeXml(`Pu=${formatForce(input.puKN, unit, 0)}  Mux=${formatMoment(res.muXKNm, unit, 0)}  Muy=${formatMoment(res.muYKNm, unit, 0)}  Vu=${formatForce(res.vuResultantKN, unit, 0)}`)}
  </text>

  <!-- RIGHT PANEL: X-Z ELEVATION OR 3D OBLIQUE VIEW (Synced with Active UI Mode) -->
  <rect x="${p2X}" y="${pTop}" width="${p2W}" height="${pH}" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>
  <text x="${p2X + 12}" y="${pTop + 20}" font-size="10.5" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">
    ${is3DView ? '(b) 柱底板與混凝土基座 3D 斜視剖面圖' : '(b) 柱底板與混凝土基座 X-Z 剖面圖'}
  </text>
  <text x="${p2X + p2W - 10}" y="${pTop + 20}" text-anchor="end" font-size="9" font-weight="700" fill="${res.bearingRatio <= 1 ? C.ok : C.ng}" font-family="${FONT_MONO}">
    ${escapeXml(`fp=${formatStress(res.bearingStressMpa, 1)} / ${formatStress(res.fpMaxMpa, 1)} (√A2/A1=${res.sqrtA2A1.toFixed(2)})`)}
  </text>

  ${
    is3DView
      ? (() => {
          const anchorUtils = res.anchors.map((_, idx) => {
            const af = res.anchorForces[idx];
            const tKN = af?.tensionKN ?? 0;
            const vKN = af?.shearResultantKN ?? 0;
            const rN = tKN > 1e-4 ? tKN / Math.max(res.concreteCh17.phiNsaSingleKN, 0.1) : 0;
            const rV = vKN > 1e-4 ? vKN / Math.max(res.concreteCh17.phiVsaSingleKN, 0.1) : 0;
            const ch17Comb = rN <= 0.2 || rV <= 0.2 ? Math.max(rN, rV) : (rN + rV) / 1.2;
            return Math.max(af?.steelInteractionRatio ?? 0, ch17Comb);
          });
          const wrappedSvg = renderToStaticMarkup(
            createElement(
              'svg',
              null,
              createElement(BasePlate3DObliqueGroup, {
                input,
                result: res,
                unit,
                isDark: false,
                camera: activeCamera3D,
                onChangeCamera: () => {},
                anchorUtils,
                selectedAnchorId: null,
                interactive: false,
                reportMode: true,
                paneLeft: p2X + 4,
                paneTop: pTop + 26,
                paneWidth: p2W - 8,
                paneHeight: pH - 76,
                svgHeight: H,
              })
            )
          );
          return wrappedSvg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
        })()
      : `
  <!-- Column Stub -->
  <rect x="${(elevCx - eColW / 2).toFixed(1)}" y="${pTop + 42}" width="${eColW.toFixed(1)}" height="${(ePlateTop - (pTop + 42)).toFixed(1)}" fill="${C.steelFill}" stroke="${C.steelStroke}" stroke-width="1.6"/>
  <line x1="${(elevCx - eColW / 2 + 8).toFixed(1)}" y1="${pTop + 42}" x2="${(elevCx - eColW / 2 + 8).toFixed(1)}" y2="${ePlateTop}" stroke="${C.steelStroke}" stroke-width="0.9" stroke-opacity="0.55"/>
  <line x1="${(elevCx + eColW / 2 - 8).toFixed(1)}" y1="${pTop + 42}" x2="${(elevCx + eColW / 2 - 8).toFixed(1)}" y2="${ePlateTop}" stroke="${C.steelStroke}" stroke-width="0.9" stroke-opacity="0.55"/>

  <!-- Axial Force Pu arrow -->
  <line x1="${elevCx}" y1="${pTop + 34}" x2="${elevCx}" y2="${pTop + 78}" stroke="${C.ng}" stroke-width="2.4" marker-end="url(#bpArrowRed)"/>
  <text x="${elevCx + 8}" y="${pTop + 56}" font-size="9" font-weight="700" fill="${C.ng}" font-family="${FONT_MONO}">${escapeXml(`Pu=${formatForce(input.puKN, unit, 0)}`)}</text>

  <!-- Base Plate + Non-Shrink Cement Grout Layer + RC Pedestal -->
  <rect x="${ePlateLeft.toFixed(1)}" y="${ePlateTop.toFixed(1)}" width="${ePlateW.toFixed(1)}" height="${ePlateH.toFixed(1)}" fill="#93C5FD" stroke="${C.navy}" stroke-width="1.5"/>
  ${
    eGroutH > 0
      ? (() => {
          const pts = `${ePlateLeft.toFixed(1)},${ePlateBot.toFixed(1)} ${ePlateRight.toFixed(1)},${ePlateBot.toFixed(1)} ${(ePlateRight + eGroutBevel).toFixed(1)},${ePedTop.toFixed(1)} ${(ePlateLeft - eGroutBevel).toFixed(1)},${ePedTop.toFixed(1)}`;
          return `
            <polygon points="${pts}" fill="#FEF3C7" stroke="#B45309" stroke-width="1.2"/>
            <polygon points="${pts}" fill="url(#groutHatchBp)"/>
          `;
        })()
      : ''
  }
  <rect x="${(elevCx - ePedW / 2).toFixed(1)}" y="${ePedTop.toFixed(1)}" width="${ePedW.toFixed(1)}" height="${ePedH.toFixed(1)}" fill="${C.concrete}" stroke="${C.concreteStroke}" stroke-width="1.5"/>
  <rect x="${(elevCx - ePedW / 2).toFixed(1)}" y="${ePedTop.toFixed(1)}" width="${ePedW.toFixed(1)}" height="${ePedH.toFixed(1)}" fill="url(#concHatchBp)"/>
  ${
    res.a2SpreadMm > 1 && eA2DepthPx > 4
      ? (() => {
          const x1L = ePlateLeft;
          const x1R = ePlateRight;
          const x2L = ePlateLeft - eA2Bevel;
          const x2R = ePlateRight + eA2Bevel;
          const y2 = ePedTop + eA2DepthPx;
          return `
            <polygon points="${x1L.toFixed(1)},${ePedTop.toFixed(1)} ${x1R.toFixed(1)},${ePedTop.toFixed(1)} ${x2R.toFixed(1)},${y2.toFixed(1)} ${x2L.toFixed(1)},${y2.toFixed(1)}" fill="#D97706" fill-opacity="0.14" stroke="#92400E" stroke-width="1.1" stroke-dasharray="4 2.5"/>
            <text x="${(x2R - 4).toFixed(1)}" y="${(y2 - 3).toFixed(1)}" text-anchor="end" font-size="7.6" font-weight="700" fill="#92400E" font-family="${FONT_MONO}">1:2 截頭錐 A2</text>
          `;
        })()
      : ''
  }

  ${shearLugSvg}
  ${elevAnchorsSvg}

  <!-- Dimensions on Elevation: ha, hef, tp & Non-Shrink Grout Layer tg -->
  ${drawCadVDim(elevCx + ePedW / 2 + 22, ePedTop, ePedBot, `ha=${pedH}mm`, elevCx + ePedW / 2, C.navy, 8.8)}
  ${drawCadVDim(elevCx - ePedW / 2 - 18, ePedTop, ePedTop + eHefPx, `hef=${ch17.hefEffectiveMm.toFixed(0)}`, elevCx - ePedW / 2, C.blue, 8.5)}
  <polyline points="${ePlateRight.toFixed(1)},${(ePlateTop + ePlateH / 2).toFixed(1)} ${Math.min(ePlateRight + 10, p2X + p2W - 72).toFixed(1)},${(ePlateTop - 26).toFixed(1)} ${(p2X + p2W - 12).toFixed(1)},${(ePlateTop - 26).toFixed(1)}" fill="none" stroke="${C.navy}" stroke-width="0.85"/>
  <circle cx="${ePlateRight.toFixed(1)}" cy="${(ePlateTop + ePlateH / 2).toFixed(1)}" r="1.8" fill="${C.navy}"/>
  <text x="${(p2X + p2W - 12).toFixed(1)}" y="${(ePlateTop - 29).toFixed(1)}" text-anchor="end" font-size="8.4" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">底板厚 tp=${input.plateThicknessMm}mm</text>
  ${
    eGroutH > 0
      ? (() => {
          const gAx = ePlateRight + eGroutBevel * 0.55;
          const gAy = ePlateBot + eGroutH / 2;
          const gShelfY = ePlateTop - 9;
          const gElbowX = Math.min(gAx + 12, p2X + p2W - 102);
          return `
            <polyline points="${gAx.toFixed(1)},${gAy.toFixed(1)} ${gElbowX.toFixed(1)},${gShelfY.toFixed(1)} ${(p2X + p2W - 12).toFixed(1)},${gShelfY.toFixed(1)}" fill="none" stroke="#B45309" stroke-width="0.95"/>
            <circle cx="${gAx.toFixed(1)}" cy="${gAy.toFixed(1)}" r="2" fill="#B45309"/>
            <text x="${(p2X + p2W - 12).toFixed(1)}" y="${(gShelfY - 3).toFixed(1)}" text-anchor="end" font-size="8.3" font-weight="700" fill="#92400E" font-family="${FONT_SANS}">${escapeXml(`無收縮水泥層 tg=${groutMm}mm`)}</text>
          `;
        })()
      : ''
  }

  <!-- Concrete Bearing Stress Block along X -->
  <polygon points="${stressPts.join(' ')}" fill="#EF4444" fill-opacity="0.22" stroke="#DC2626" stroke-width="1.6"/>
  <line x1="${ePlateLeft.toFixed(1)}" y1="${stressBaseY.toFixed(1)}" x2="${ePlateRight.toFixed(1)}" y2="${stressBaseY.toFixed(1)}" stroke="${C.borderStrong}" stroke-width="1.1"/>
  <text x="${elevCx}" y="${(stressBaseY + 14).toFixed(1)}" text-anchor="middle" font-size="8.6" font-weight="600" fill="${C.ng}" font-family="${FONT_SANS}">
    ${escapeXml(`混凝土線性承壓分佈 (q_max=${formatStress(res.bearingStressMpa, 1)} · 錨栓總拉力 Tu=${formatForce(res.tensionForceTuKN, unit, 1)})`)}
  </text>
  `
  }

  <!-- 2D FEM Summary Strip -->
  <rect x="${p2X + 12}" y="${pTop + pH - 46}" width="${p2W - 24}" height="36" rx="5" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="0.9"/>
  <text x="${p2X + 20}" y="${pTop + pH - 31}" font-size="8.6" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">
    ${escapeXml(`2D Plate FEM (${res.femMeshLabel}): Mxx=${knToTonf(res.femMxxKNmPerM).toFixed(2)}, Myy=${knToTonf(res.femMyyKNmPerM).toFixed(2)}, M_des=${formatUnitMoment(res.femMDesignKNmPerM, 2)}`)}
  </text>
  <text x="${p2X + 20}" y="${pTop + pH - 17}" font-size="8.4" fill="${C.blue}" font-family="${FONT_MONO}">
    ${escapeXml(`δmax=${res.femMaxDeflectionMm.toFixed(2)}mm · φMn=${formatUnitMoment(res.femPlateCapKNmPerM, 2)} · tp,req=${res.tpReqMm.toFixed(1)}mm (D/C=${res.plateThicknessRatio.toFixed(3)})`)}
  </text>

  <!-- BOTTOM DUAL LEGEND STRIP (y: 446..492) -->
  <rect x="16" y="446" width="${W - 32}" height="46" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>

  <!-- Legend 1: Base Plate Stress Diverging Scale -->
  <text x="28" y="462" font-size="8.8" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">底板應力色階（底板受拉 T− ← 中性軸 N.A. → 底板受壓 C+）</text>
  <rect x="28" y="468" width="445" height="10" rx="2.5" fill="url(#bpDivBar)" stroke="${C.border}" stroke-width="0.7"/>
  <text x="28" y="488" font-size="7.8" font-weight="700" fill="#1D4ED8" font-family="${FONT_SANS}">底板受拉 T− (脫離/錨栓拉區)</text>
  <text x="250" y="488" text-anchor="middle" font-size="7.8" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">N.A. (s=0)</text>
  <text x="473" y="488" text-anchor="end" font-size="7.8" font-weight="700" fill="#DC2626" font-family="${FONT_SANS}">底板受壓 C+ (混凝土承壓區)</text>

  <!-- Divider -->
  <line x1="504" y1="452" x2="504" y2="486" stroke="${C.grid}" stroke-width="1.2"/>

  <!-- Legend 2: Anchor Bolt D/C 9-Stop Scale -->
  <text x="522" y="462" font-size="8.8" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">錨栓圓點受力色階（單支錨栓鋼材合應力 D/C 利用率）</text>
  <rect x="522" y="468" width="484" height="10" rx="2.5" fill="url(#bpAnchorBar)" stroke="${C.border}" stroke-width="0.7"/>
  <text x="522" y="488" font-size="7.8" fill="#0284C7" font-family="${FONT_MONO}">0.00 (無拉力/低受力)</text>
  <text x="720" y="488" text-anchor="middle" font-size="7.8" fill="#059669" font-family="${FONT_MONO}">0.50</text>
  <text x="908" y="488" text-anchor="middle" font-size="7.8" font-weight="700" fill="#DC2626" font-family="${FONT_MONO}">1.00 極限</text>
  <text x="1006" y="488" text-anchor="end" font-size="7.8" font-weight="700" fill="#7E22CE" font-family="${FONT_MONO}">1.25+ NG</text>
</svg>`.trim();

  return { svg, width: W, height: H };
}

// ============================================================================
// FIGURE 4B: Base Plate 2D Plate FEM 4-Up Midas-Style Contour Sheet (Mxx/Myy/Vxx/Vyy)
// ============================================================================
export function buildBasePlateFemContourReportSvg(
  model: SteelDesignModel,
  res: SteelBasePlateResult,
  figLabel = '圖 2'
): { svg: string; width: number; height: number } {
  const W = 1040;
  const H = 748;
  const input = model.baseplate;
  const contour = res.femContour;
  const N = Math.max(input.plateNMm, 100);
  const B = Math.max(input.plateBMm, 100);
  const halfN = N / 2;
  const halfB = B / 2;

  const panels: Array<{
    fieldId: FemContourFieldId;
    title: string;
    x: number;
    y: number;
    w: number;
    h: number;
  }> = [
    { fieldId: 'mxx', title: '彎矩圖 (1) Mxx（未提供依結點平均之單元內力值）', x: 16, y: 50, w: 498, h: 338 },
    { fieldId: 'myy', title: '彎矩圖 (2) Myy（未提供依結點平均之單元內力值）', x: 526, y: 50, w: 498, h: 338 },
    { fieldId: 'vxx', title: '剪力圖 (1) Vxx（未提供依結點平均之單元內力值）', x: 16, y: 398, w: 498, h: 338 },
    { fieldId: 'vyy', title: '剪力圖 (2) Vyy（未提供依結點平均之單元內力值）', x: 526, y: 398, w: 498, h: 338 },
  ];

  const panelsSvg = panels
    .map((p) => {
      const meta = CONTOUR_FIELD_META[p.fieldId];
      const unitMode = 'kN' as const;
      const scaleFactor = meta.scaleFactor(unitMode);
      const unitLabel = meta.unitLabel(unitMode);
      const { data, peak } = getContourFieldArrayAndPeak(contour, p.fieldId, 'raw');
      const legendScale = computeMidasLegendScale(
        data,
        contour.clampedElem,
        meta.skipClamped,
        scaleFactor,
        meta.isShearOrSignedSpike
      );

      const plateMaxW = 420;
      const plateMaxH = 242;
      const pxPerMm = Math.min(plateMaxW / N, plateMaxH / B);
      const drawW = N * pxPerMm;
      const drawH = B * pxPerMm;
      const plateX = p.x + (p.w - drawW) / 2;
      const plateY = p.y + 30 + (plateMaxH - drawH) / 2;
      const toX = (xMm: number) => plateX + (xMm + halfN) * pxPerMm;
      const toY = (yMm: number) => plateY + (halfB - yMm) * pxPerMm;

      // Group deformed Q4 element polygons by color band (13 compact <path> layers)
      const { nx, ny, nodeX, nodeY, clampedElem } = contour;
      const ny1 = ny + 1;
      const bandPaths: string[][] = Array.from({ length: 13 }, () => []);
      for (let ex = 0; ex < nx; ex++) {
        const col0 = ex * ny1;
        const col1 = (ex + 1) * ny1;
        for (let ey = 0; ey < ny; ey++) {
          const n0 = col0 + ey;
          const n1 = col1 + ey;
          const n2 = col1 + ey + 1;
          const n3 = col0 + ey + 1;
          const eIdx = ex * ny + ey;
          const band =
            meta.skipClamped && clampedElem[eIdx]
              ? 12
              : mapValueToMidasBand(data[eIdx] * scaleFactor, legendScale);
          bandPaths[band].push(
            `M${toX(nodeX[n0]).toFixed(1)} ${toY(nodeY[n0]).toFixed(1)}L${toX(nodeX[n1]).toFixed(1)} ${toY(nodeY[n1]).toFixed(1)}L${toX(nodeX[n2]).toFixed(1)} ${toY(nodeY[n2]).toFixed(1)}L${toX(nodeX[n3]).toFixed(1)} ${toY(nodeY[n3]).toFixed(1)}Z`
          );
        }
      }
      const quadFillLayers = bandPaths
        .map((segs, bIdx) => {
          if (segs.length === 0) return '';
          const fill = bIdx === 12 ? '#E2E8F0' : MIDAS_CONTOUR_COLORS[bIdx];
          return `<path d="${segs.join('')}" fill="${fill}" stroke="${fill}" stroke-width="0.25"/>`;
        })
        .join('');

      // Crisp curved white FEM mesh polylines
      const gridPathParts: string[] = [];
      for (let ix = 0; ix <= nx; ix++) {
        const col = ix * ny1;
        const pts: string[] = [];
        for (let iy = 0; iy <= ny; iy++) {
          const ni = col + iy;
          pts.push(`${iy === 0 ? 'M' : 'L'}${toX(nodeX[ni]).toFixed(1)} ${toY(nodeY[ni]).toFixed(1)}`);
        }
        gridPathParts.push(pts.join(''));
      }
      for (let iy = 0; iy <= ny; iy++) {
        const pts: string[] = [];
        for (let ix = 0; ix <= nx; ix++) {
          const ni = ix * ny1 + iy;
          pts.push(`${ix === 0 ? 'M' : 'L'}${toX(nodeX[ni]).toFixed(1)} ${toY(nodeY[ni]).toFixed(1)}`);
        }
        gridPathParts.push(pts.join(''));
      }

      // Column outline
      const sec = res.colSection;
      const isRotY = res.columnOrientation === 'Y';
      const dX = isRotY ? sec.bfMm : sec.dMm;
      const bY = isRotY ? sec.dMm : sec.bfMm;
      const colW = dX * pxPerMm;
      const colH = bY * pxPerMm;
      const colTf = Math.max(sec.tfMm * pxPerMm, 2.2);
      const colTw = Math.max(sec.twMm * pxPerMm, 1.8);
      const cx = toX(0);
      const cy = toY(0);
      const colX0 = cx - colW / 2;
      const colY0 = cy - colH / 2;
      let colSvg = '';
      if (sec.category === 'BOX') {
        colSvg = `<rect x="${colX0.toFixed(1)}" y="${colY0.toFixed(1)}" width="${colW.toFixed(1)}" height="${colH.toFixed(1)}" fill="none" stroke="#0F172A" stroke-width="1.2" stroke-dasharray="3.5 2"/>`;
      } else if (sec.category === 'PIPE') {
        colSvg = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${((dX / 2) * pxPerMm).toFixed(1)}" fill="none" stroke="#0F172A" stroke-width="1.2" stroke-dasharray="3.5 2"/>`;
      } else if (isRotY) {
        const dPath = `M${colX0.toFixed(1)} ${colY0.toFixed(1)}H${(colX0 + colW).toFixed(1)}V${(colY0 + colTf).toFixed(1)}H${(cx + colTw / 2).toFixed(1)}V${(colY0 + colH - colTf).toFixed(1)}H${(colX0 + colW).toFixed(1)}V${(colY0 + colH).toFixed(1)}H${colX0.toFixed(1)}V${(colY0 + colH - colTf).toFixed(1)}H${(cx - colTw / 2).toFixed(1)}V${(colY0 + colTf).toFixed(1)}H${colX0.toFixed(1)}Z`;
        colSvg = `<path d="${dPath}" fill="none" stroke="#0F172A" stroke-width="1.15" stroke-dasharray="3.5 2" stroke-opacity="0.85"/>`;
      } else {
        const dPath = `M${colX0.toFixed(1)} ${colY0.toFixed(1)}H${(colX0 + colTf).toFixed(1)}V${(cy - colTw / 2).toFixed(1)}H${(colX0 + colW - colTf).toFixed(1)}V${colY0.toFixed(1)}H${(colX0 + colW).toFixed(1)}V${(colY0 + colH).toFixed(1)}H${(colX0 + colW - colTf).toFixed(1)}V${(cy + colTw / 2).toFixed(1)}H${(colX0 + colTf).toFixed(1)}V${(colY0 + colH).toFixed(1)}H${colX0.toFixed(1)}Z`;
        colSvg = `<path d="${dPath}" fill="none" stroke="#0F172A" stroke-width="1.15" stroke-dasharray="3.5 2" stroke-opacity="0.85"/>`;
      }

      // Pink anchor bolt circles
      const anchorR = Math.max(Math.min((input.anchorDiaMm / 2) * pxPerMm * 1.15, 5.2), 3.2);
      const anchorsSvg = res.anchors
        .map(
          (a) =>
            `<circle cx="${toX(a.xMm).toFixed(1)}" cy="${toY(a.yMm).toFixed(1)}" r="${anchorR.toFixed(1)}" fill="#F9C6D9" stroke="#9D174D" stroke-opacity="0.45" stroke-width="0.6"/>`
        )
        .join('');

      // Blue × peak marker + white callout box
      const peakVal = peak.val * scaleFactor;
      const peakLabel = formatMidasCalloutValue(peakVal, unitLabel);
      const pkX = toX(peak.xMm);
      const pkY = toY(peak.yMm);
      const boxW = Math.max(peakLabel.length * 5.8 + 10, 68);
      const boxH = 16;
      const flipLeft = pkX + 8 + boxW > plateX + drawW - 2;
      const flipDown = pkY - boxH - 4 < plateY + 2;
      const bx = flipLeft ? Math.max(plateX + 2, pkX - 7 - boxW) : pkX + 7;
      const by = flipDown ? Math.min(plateY + drawH - boxH - 2, pkY + 5) : pkY - boxH - 4;

      // 12-band discrete rainbow legend bar with staggered upper/lower ticks
      const barW = 432;
      const barH = 12;
      const barX = p.x + (p.w - barW) / 2;
      const barY = p.y + p.h - 32;
      const segW = barW / 12;
      const barRects = MIDAS_CONTOUR_COLORS.map(
        (hex, i) =>
          `<rect x="${(barX + i * segW).toFixed(1)}" y="${barY}" width="${(segW + 0.3).toFixed(1)}" height="${barH}" fill="${hex}"/>`
      ).join('');
      const barTicks = legendScale.ticks
        .map((tv, j) => {
          const tx = barX + j * segW;
          const isUpper = j % 2 === 1;
          const ty = isUpper ? barY - 3.5 : barY + barH + 10.5;
          const anchor = j === 0 ? 'start' : j === 12 ? 'end' : 'middle';
          const fw = j === 0 || j === 12 ? '700' : '500';
          return `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" font-size="8.2" font-weight="${fw}" fill="${C.ink}" font-family="${FONT_MONO}">${escapeXml(formatMidasTick(tv))}</text>`;
        })
        .join('');

      return `
        <rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="6" fill="#FFFFFF" stroke="${C.border}" stroke-width="0.9"/>
        <text x="${p.x + 12}" y="${p.y + 19}" font-size="10.2" font-weight="700" fill="${C.navy}" font-family="${FONT_SANS}">${escapeXml(p.title)}</text>
        <text x="${p.x + p.w - 10}" y="${p.y + 19}" text-anchor="end" font-size="8.8" font-weight="700" fill="${C.blue}" font-family="${FONT_MONO}">${escapeXml(`極值 ${peakLabel}`)}</text>
        ${quadFillLayers}
        <path d="${gridPathParts.join('')}" fill="none" stroke="#FFFFFF" stroke-opacity="0.72" stroke-width="${nx > 40 ? 0.38 : 0.55}" stroke-linejoin="round"/>
        <rect x="${plateX.toFixed(1)}" y="${plateY.toFixed(1)}" width="${drawW.toFixed(1)}" height="${drawH.toFixed(1)}" fill="none" stroke="#94A3B8" stroke-width="0.8"/>
        ${colSvg}
        ${anchorsSvg}
        <line x1="${(pkX - 5).toFixed(1)}" y1="${(pkY - 5).toFixed(1)}" x2="${(pkX + 5).toFixed(1)}" y2="${(pkY + 5).toFixed(1)}" stroke="#0022FF" stroke-width="1.6"/>
        <line x1="${(pkX - 5).toFixed(1)}" y1="${(pkY + 5).toFixed(1)}" x2="${(pkX + 5).toFixed(1)}" y2="${(pkY - 5).toFixed(1)}" stroke="#0022FF" stroke-width="1.6"/>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH}" rx="1.5" fill="#FFFFFF" fill-opacity="0.96" stroke="#64748B" stroke-width="0.7"/>
        <text x="${(bx + boxW / 2).toFixed(1)}" y="${(by + 11.2).toFixed(1)}" text-anchor="middle" font-size="8.8" font-weight="700" fill="${C.navy}" font-family="${FONT_MONO}">${escapeXml(peakLabel)}</text>
        ${barRects}
        <rect x="${barX.toFixed(1)}" y="${barY}" width="${barW}" height="${barH}" fill="none" stroke="#94A3B8" stroke-width="0.6"/>
        ${barTicks}
      `;
    })
    .join('');

  const meshModeTag = res.femMeshType === 'smoothed_anchor' ? '錨栓貼合平滑' : '正交';
  const supportModeTag = res.femSupportMode === 'winkler' ? 'Winkler彈性基礎' : '剛性線性接觸';

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="8" fill="${C.cardBg}" stroke="${C.border}" stroke-width="1"/>
  <rect x="6" y="6" width="${W - 12}" height="36" rx="8" fill="${C.navy}"/>
  <rect x="6" y="34" width="${W - 12}" height="8" fill="${C.navy}"/>
  <text x="20" y="29" font-size="12.8" font-weight="700" fill="#FFFFFF" font-family="${FONT_SANS}">
    ${escapeXml(`${figLabel}　2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)`)}
  </text>
  <text x="${W - 20}" y="29" text-anchor="end" font-size="10.2" font-weight="700" fill="#7DD3FC" font-family="${FONT_MONO}">
    ${escapeXml(`${res.femMeshLabel} ${meshModeTag} · ${supportModeTag} · Mxx=${res.femMxxKNmPerM.toFixed(1)} / Myy=${res.femMyyKNmPerM.toFixed(1)} kN·m/m`)}
  </text>
  ${panelsSvg}
</svg>`.trim();

  return { svg, width: W, height: H };
}

