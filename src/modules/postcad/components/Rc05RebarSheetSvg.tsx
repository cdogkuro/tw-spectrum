import React, { useEffect, useRef } from 'react';
import {
  buildBeamCrossSectionSteelGeometry,
  buildColumnCrossSectionSteelGeometry,
  primitivesToSvgPath,
} from '../utils/stirrupHookGeometry';
import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  BeamZoneRebar,
  ColumnRebarDesignResult,
  compareBeamDesignsBySectionAndMember,
  computeBeamStirrupEndZoneCm,
  computeColumnElevationLapSplicePlan,
  computeGirderCutoffPlan,
  ConcreteDesignParams,
  formatUniqueStrengthLabel,
  getColumnMidZoneStirrup,
  isTopRoofStory,
  RebarDesignResult,
} from '../utils/twConcreteCode';
import {
  formatStoryMemberLabel,
  stripStoryPrefixFromLabel,
} from '../utils/storyConvention';

export interface Rc05LayerVisibility {
  conc: boolean;
  rebar: boolean;
  stirrup: boolean;
  dim: boolean;
  symbol: boolean;
  text: boolean;
  border: boolean;
}

export const DEFAULT_RC05_LAYERS: Rc05LayerVisibility = {
  conc: true,
  rebar: true,
  stirrup: true,
  dim: true,
  symbol: true,
  text: true,
  border: true,
};

export type Rc05BeamStyle = 'girder' | 'secondary';
export type Rc05BeamViewMode = 'elevation' | 'sections';
export type Rc05ColorTheme = 'cadDark' | 'printLight';
export type Rc05SheetSize = 'A0' | 'A1' | 'A2' | 'A3' | 'A4';
export const RC05_DRAWING_SCALES = [10, 15, 20, 25, 30, 40, 50, 100] as const;
export type Rc05DrawingScale = (typeof RC05_DRAWING_SCALES)[number];

/**
 * Exact real-world cm -> SVG viewBox units conversion for the selected ISO paper frame & drawing scale.
 * SVG viewBox width is 1400 units = sheet widthMm on paper, so:
 *   1 cm real = (10 / drawingScale) mm on paper = (10 / drawingScale) * (1400 / widthMm) SVG units.
 */
export function getPxPerCm(
  sheetSize: Rc05SheetSize = 'A1',
  drawingScale: Rc05DrawingScale = 20
): number {
  const spec = RC05_SHEET_FRAMES[sheetSize];
  return (10 / drawingScale) * (1400 / spec.widthMm);
}

export interface SheetFrameSpec {
  id: Rc05SheetSize;
  label: string;
  widthMm: number;
  heightMm: number;
  marginMm: number;
  scaleText: string;
  showZoneGrid: boolean;
}

export const RC05_SHEET_FRAMES: Record<Rc05SheetSize, SheetFrameSpec> = {
  A0: {
    id: 'A0',
    label: 'A0 (1189×841)',
    widthMm: 1189,
    heightMm: 841,
    marginMm: 20,
    scaleText: 'NTS / 1:15',
    showZoneGrid: true,
  },
  A1: {
    id: 'A1',
    label: 'A1 (841×594)',
    widthMm: 841,
    heightMm: 594,
    marginMm: 15,
    scaleText: 'NTS / 1:20',
    showZoneGrid: true,
  },
  A2: {
    id: 'A2',
    label: 'A2 (594×420)',
    widthMm: 594,
    heightMm: 420,
    marginMm: 12,
    scaleText: 'NTS / 1:25',
    showZoneGrid: true,
  },
  A3: {
    id: 'A3',
    label: 'A3 (420×297)',
    widthMm: 420,
    heightMm: 297,
    marginMm: 10,
    scaleText: 'NTS / 1:30',
    showZoneGrid: false,
  },
  A4: {
    id: 'A4',
    label: 'A4 (297×210)',
    widthMm: 297,
    heightMm: 210,
    marginMm: 8,
    scaleText: 'NTS / 1:40',
    showZoneGrid: false,
  },
};

interface Palette {
  bg: string;
  grid: string;
  conc: string;
  concFill: string;
  rebar: string;
  stirrup: string;
  dim: string;
  symbol: string;
  text: string;
  textSub: string;
  borderOuter: string;
  borderInner: string;
  titleAccent: string;
}

const PALETTES: Record<Rc05ColorTheme, Palette> = {
  cadDark: {
    bg: '#080b10',
    grid: '#111824',
    conc: '#22c55e', // AutoCAD Color 3 (C-MAIN / C-3)
    concFill: 'rgba(15, 23, 42, 0.55)',
    rebar: '#e845f5', // AutoCAD Color 6 (C-6)
    stirrup: '#d946ef', // AutoCAD Color 6 (C-6) / section stirrup
    dim: '#ff4d4f', // AutoCAD Color 1 (DIM)
    symbol: '#00e5ff', // AutoCAD Color 4 (C-4)
    text: '#facc15', // AutoCAD Color 2 (TEXT / STL)
    textSub: '#86efac', // AutoCAD Color 3 (C-TEXT)
    borderOuter: '#facc15',
    borderInner: '#22c55e',
    titleAccent: '#00e5ff',
  },
  printLight: {
    bg: '#ffffff',
    grid: '#e2e8f0',
    conc: '#166534',
    concFill: '#f8fafc',
    rebar: '#86198f',
    stirrup: '#6b21a8',
    dim: '#b91c1c',
    symbol: '#0369a1',
    text: '#0f172a',
    textSub: '#334155',
    borderOuter: '#0f172a',
    borderInner: '#166534',
    titleAccent: '#0369a1',
  },
};

/** Horizontal CAD zigzag break-line (截斷符號) as used on columns in RC05 */
const BreakLineH: React.FC<{
  x1: number;
  x2: number;
  y: number;
  stroke: string;
}> = ({ x1, x2, y, stroke }) => {
  const mid = (x1 + x2) / 2;
  const z = 7;
  const d = `M ${x1 - 9} ${y} L ${mid - 9} ${y} L ${mid - 3.5} ${y - z} L ${mid + 3.5} ${y + z} L ${mid + 9} ${y} L ${x2 + 9} ${y}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth="1.0" />;
};

/** Vertical CAD zigzag break-line (截斷符號) as used on slab/beam cut ends in RC05 */
const BreakLineV: React.FC<{
  x: number;
  y1: number;
  y2: number;
  stroke: string;
  strokeWidth?: number;
  scale?: number;
}> = ({ x, y1, y2, stroke, strokeWidth = 1.0, scale = 1 }) => {
  const mid = (y1 + y2) / 2;
  const span = Math.abs(y2 - y1);
  const z = Math.min(span * 0.22, 5.5 * scale);
  const halfZig = Math.min(span * 0.26, 7 * scale);
  const innerZig = halfZig * (2.5 / 7);
  const ext = Math.min(span * 0.22, 6 * scale);
  const d = `M ${x} ${y1 - ext} L ${x} ${mid - halfZig} L ${x - z} ${mid - innerZig} L ${x + z} ${mid + innerZig} L ${x} ${mid + halfZig} L ${x} ${y2 + ext}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth={strokeWidth} />;
};

/** RC05 Horizontal Dimension Line with scale-proportional 45° architectural slash ticks */
const DimH: React.FC<{
  x1: number;
  x2: number;
  yDim: number;
  yExtStart: number;
  label: string;
  subLabel?: string;
  labelAbove?: boolean;
  compact?: boolean;
  strokeWidth?: number;
  scale?: number;
  pal: Palette;
  showDim: boolean;
  showText: boolean;
}> = ({
  x1,
  x2,
  yDim,
  yExtStart,
  label,
  subLabel,
  labelAbove = true,
  compact = false,
  strokeWidth = 0.75,
  scale = 1,
  pal,
  showDim,
  showText,
}) => {
  const s = scale;
  const tick = (compact ? 2.8 : 3.4) * s;
  const extOver = 4.5 * s;
  const dir = yDim < yExtStart ? -1 : 1;
  const midX = (x1 + x2) / 2;
  const mainFontSize = (compact ? 9.8 : 11.5) * s;
  const subFontSize = (compact ? 8.6 : 9.8) * s;
  const textY = labelAbove ? yDim - 5 * s : yDim + mainFontSize + 3.5 * s;
  const subStep = (compact ? 11.5 : 13.5) * s;

  return (
    <g>
      {showDim && (
        <g stroke={pal.dim} strokeWidth={strokeWidth} fill="none">
          {/* Extension lines */}
          <line x1={x1} y1={yExtStart} x2={x1} y2={yDim + dir * extOver} />
          <line x1={x2} y1={yExtStart} x2={x2} y2={yDim + dir * extOver} />
          {/* Main dimension line */}
          <line x1={x1 - extOver * 0.5} y1={yDim} x2={x2 + extOver * 0.5} y2={yDim} />
          {/* 45° architectural diagonal slash ticks */}
          <line
            x1={x1 - tick}
            y1={yDim + tick}
            x2={x1 + tick}
            y2={yDim - tick}
            strokeWidth={strokeWidth * 1.3}
          />
          <line
            x1={x2 - tick}
            y1={yDim + tick}
            x2={x2 + tick}
            y2={yDim - tick}
            strokeWidth={strokeWidth * 1.3}
          />
        </g>
      )}
      {showText && (
        <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif" textAnchor="middle">
          <text x={midX} y={textY} fill={pal.text} fontSize={mainFontSize} fontWeight="600">
            {label}
          </text>
          {subLabel && (
            <text
              x={midX}
              y={labelAbove ? textY - subStep : textY + subStep}
              fill={pal.textSub}
              fontSize={subFontSize}
              fontWeight="500"
            >
              {subLabel}
            </text>
          )}
        </g>
      )}
    </g>
  );
};

/** RC05 Vertical Dimension Line with scale-proportional 45° architectural slash ticks */
const DimV: React.FC<{
  y1: number;
  y2: number;
  xDim: number;
  xExtStart: number;
  label: string;
  subLabel?: string;
  labelLeft?: boolean;
  compact?: boolean;
  strokeWidth?: number;
  scale?: number;
  pal: Palette;
  showDim: boolean;
  showText: boolean;
}> = ({
  y1,
  y2,
  xDim,
  xExtStart,
  label,
  subLabel,
  labelLeft = true,
  compact = false,
  strokeWidth = 0.75,
  scale = 1,
  pal,
  showDim,
  showText,
}) => {
  const s = scale;
  const tick = (compact ? 2.8 : 3.4) * s;
  const extOver = 4.5 * s;
  const dir = xDim < xExtStart ? -1 : 1;
  const midY = (y1 + y2) / 2;
  const mainFontSize = (compact ? 9.8 : 11.5) * s;
  const subFontSize = (compact ? 8.6 : 9.8) * s;
  const textGap = 6.5 * s;
  const subStep = (compact ? 11.5 : 13.0) * s;
  const mainY = subLabel ? midY - subStep * 0.2 : midY + mainFontSize * 0.35;

  return (
    <g>
      {showDim && (
        <g stroke={pal.dim} strokeWidth={strokeWidth} fill="none">
          <line x1={xExtStart} y1={y1} x2={xDim + dir * extOver} y2={y1} />
          <line x1={xExtStart} y1={y2} x2={xDim + dir * extOver} y2={y2} />
          <line x1={xDim} y1={y1 - extOver * 0.5} x2={xDim} y2={y2 + extOver * 0.5} />
          <line
            x1={xDim - tick}
            y1={y1 + tick}
            x2={xDim + tick}
            y2={y1 - tick}
            strokeWidth={strokeWidth * 1.3}
          />
          <line
            x1={xDim - tick}
            y1={y2 + tick}
            x2={xDim + tick}
            y2={y2 - tick}
            strokeWidth={strokeWidth * 1.3}
          />
        </g>
      )}
      {showText && (
        <g
          fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif"
          textAnchor={labelLeft ? 'end' : 'start'}
        >
          <text
            x={labelLeft ? xDim - textGap : xDim + textGap}
            y={mainY}
            fill={pal.text}
            fontSize={mainFontSize}
            fontWeight="600"
          >
            {label}
          </text>
          {subLabel && (
            <text
              x={labelLeft ? xDim - textGap : xDim + textGap}
              y={mainY + subStep}
              fill={pal.textSub}
              fontSize={subFontSize}
              fontWeight="500"
            >
              {subLabel}
            </text>
          )}
        </g>
      )}
    </g>
  );
};

/** RC05 Section Detail Title Symbol (剖面名稱 + 青色底線 + 圓形標號), scale-proportional */
const SectionTitleBubble: React.FC<{
  x: number;
  y: number;
  title: string;
  tag: string;
  scaleText: string;
  scale?: number;
  strokeWidth?: number;
  pal: Palette;
}> = ({ x, y, title, tag, scaleText, scale = 1, strokeWidth, pal }) => {
  const s = scale;
  const r = 14.5 * s;
  const cx = x + 154 * s;
  const sw = strokeWidth ?? 0.9 * s;
  return (
    <g>
      <text
        x={x + 66 * s}
        y={y - 5.5 * s}
        textAnchor="middle"
        fill={pal.text}
        fontSize={12.5 * s}
        fontWeight="700"
        fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif"
      >
        {title}
      </text>
      <line x1={x} y1={y} x2={cx - r} y2={y} stroke={pal.symbol} strokeWidth={sw} />
      <circle cx={cx} cy={y} r={r} stroke={pal.symbol} strokeWidth={sw} fill={pal.bg} />
      <line x1={cx - r} y1={y} x2={cx + r} y2={y} stroke={pal.symbol} strokeWidth={sw * 0.8} />
      <text
        x={cx}
        y={y - 3.2 * s}
        textAnchor="middle"
        fill={pal.symbol}
        fontSize={11 * s}
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {tag}
      </text>
      <text
        x={cx}
        y={y + 9.2 * s}
        textAnchor="middle"
        fill={pal.symbol}
        fontSize={7.4 * s}
        fontWeight="600"
        fontFamily="JetBrains Mono, monospace"
      >
        {scaleText}
      </text>
    </g>
  );
};

/** Shared true-scale geometry metrics (in real cm) for MIDAS DShop / Taiwan CAD beam cross-sections */
function getBeamSectionGeomCm(b: number, h: number) {
  const slabH = Math.min(18, Math.max(10, Math.round(h * 0.25)));
  const slabExt = Math.max(5, Math.min(10, Math.round(b * 0.14 * 10) / 10));
  const extGap = 4.0;
  const dimBotOff = Math.max(17, Math.min(24, Math.round(h * 0.36)));
  const dimRightOff = Math.max(17, Math.min(24, Math.round(b * 0.52)));
  const tickHalf = Math.max(1.8, Math.min(3.2, Math.min(b, h) * 0.065));
  const extOver = Math.max(2.2, Math.min(3.6, tickHalf * 1.15));
  const dimOver = Math.max(2.0, Math.min(3.2, tickHalf * 1.05));
  const dimFs = Math.max(8.5, Math.min(12.0, Math.min(b, h) * 0.25));
  return { slabH, slabExt, extGap, dimBotOff, dimRightOff, tickHalf, extOver, dimOver, dimFs };
}

/**
 * True-scale Taiwan CAD / MIDAS DShop Beam Cross-Section Detail:
 * - Pure AutoCAD color scheme: Magenta open-ended T-beam concrete with slab wings,
 *   Green closed stirrup, solid Red longitudinal bar dots (Layer 1 & corner-seated Layer 2),
 *   Green 45° architectural tick-slash dimensions (pure numeric b at bottom, rotated -90° numeric h on right).
 * - Drawn at exact real-world cm × pxPerCm isotropic scale with linearly scale-proportional stroke widths.
 */
const Rc05BeamSectionDetail: React.FC<{
  cx: number;
  topY: number;
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  stirrupLegs?: number;
  inConfinementZone?: boolean;
  zone: BeamZoneRebar;
  positionTag: string;
  pxPerCm: number;
  stirrupNote: string;
  elevColors: BeamElevColors;
  layers: Rc05LayerVisibility;
}> = ({
  cx,
  topY,
  b,
  h,
  cover,
  stirrupDb,
  stirrupLegs = 2,
  inConfinementZone = true,
  zone,
  positionTag,
  pxPerCm,
  stirrupNote,
  elevColors,
  layers,
}) => {
  const scale = pxPerCm;
  const drawW = b * scale;
  const drawH = h * scale;
  const ox = cx - drawW / 2;
  const oy = topY;

  const geom = getBeamSectionGeomCm(b, h);
  const slabHPx = geom.slabH * scale;
  const slabExtPx = geom.slabExt * scale;
  const extGapPx = geom.extGap * scale;
  const dimBotOffPx = geom.dimBotOff * scale;
  const dimRightOffPx = geom.dimRightOff * scale;
  const tickPx = geom.tickHalf * scale;
  const extOverPx = geom.extOver * scale;
  const dimOverPx = geom.dimOver * scale;
  const dimFsPx = Math.max(3.6, geom.dimFs * scale);

  const annotScale = Math.max(0.32, Math.min(2.2, scale / 0.8323));
  // Linearly proportional stroke widths so SVG lines get thinner as drawing scale gets smaller
  const swConc = Math.max(0.14, 0.48 * scale);
  const swStirrup = Math.max(0.12, 0.40 * scale);
  const swDim = Math.max(0.10, 0.28 * scale);
  const swTick = Math.max(0.14, 0.48 * scale);
  const insetPx = Math.min(drawW * 0.22, drawH * 0.22, cover * scale);

  const dTop1 = zone.topBar.db;
  const dTop2 = (zone.topBar2 || zone.topBar).db;
  const dBot1 = zone.botBar.db;
  const dBot2 = (zone.botBar2 || zone.botBar).db;

  const rTop1 = Math.max(0.45, (dTop1 / 2) * 1.05 * scale);
  const rTop2 = Math.max(0.45, (dTop2 / 2) * 1.05 * scale);
  const rBot1 = Math.max(0.45, (dBot1 / 2) * 1.05 * scale);
  const rBot2 = Math.max(0.45, (dBot2 / 2) * 1.05 * scale);
  const barSeatPad = 0.3 * scale;

  const hasWaistBars = h > 90;
  const rWaist = Math.max(0.4, 0.75 * scale);
  const beamSteel = buildBeamCrossSectionSteelGeometry({
    b,
    h,
    cover,
    stirrupDb,
    zone,
    stirrupLegs,
    inConfinementZone,
  });
  const { barLayout } = beamSteel;
  const yTop1 = oy + (h - barLayout.yTop1) * scale;
  const yTop2 = oy + (h - barLayout.yTop2) * scale;
  const yBot1 = oy + (h - barLayout.yBot1) * scale;
  const yBot2 = oy + (h - barLayout.yBot2) * scale;
  const top1Xs = barLayout.top1Xs.map((x) => ox + x * scale);
  const top2Xs = barLayout.top2Xs.map((x) => ox + x * scale);
  const bot1Xs = barLayout.bot1Xs.map((x) => ox + x * scale);
  const bot2Xs = barLayout.bot2Xs.map((x) => ox + x * scale);
  const uStirrupPath = primitivesToSvgPath(beamSteel.uStirrup, ox, oy, h, scale);
  const capTiePath = primitivesToSvgPath(beamSteel.capTie, ox, oy, h, scale);
  const crosstiesPath =
    beamSteel.crossties.length > 0
      ? primitivesToSvgPath(beamSteel.crossties, ox, oy, h, scale)
      : '';

  const yDimBot = oy + drawH + dimBotOffPx;
  const xDimRightExt = ox + drawW + slabExtPx + extGapPx;
  const xDimRight = ox + drawW + slabExtPx + dimRightOffPx;
  const rightNumX = xDimRight - 3.6 * scale;
  const rightNumY = oy + drawH / 2;

  const visualCx = (ox - slabExtPx + xDimRight) / 2;
  const metaFs = Math.max(4.2, Math.min(14.5, 9.2 * annotScale));
  const topLabel =
    zone.topLayers[1] > 0
      ? `${zone.topLayers[0]}-${zone.topBar.metricName}/${zone.topLayers[1]}-${(zone.topBar2 || zone.topBar).metricName}`
      : `${zone.topCount}-${zone.topBar.metricName}`;
  const botLabel =
    zone.botLayers[1] > 0
      ? `${zone.botLayers[0]}-${zone.botBar.metricName}/${zone.botLayers[1]}-${(zone.botBar2 || zone.botBar).metricName}`
      : `${zone.botCount}-${zone.botBar.metricName}`;

  return (
    <g>
      {/* Magenta open-ended T-beam concrete outline with slab shoulders (matching MIDAS DShop style) */}
      {layers.conc && (
        <g stroke={elevColors.beam} strokeWidth={swConc} fill="none" strokeLinejoin="miter">
          <line
            x1={ox - slabExtPx}
            y1={oy}
            x2={ox + drawW + slabExtPx}
            y2={oy}
          />
          <polyline
            points={`${ox - slabExtPx},${oy + slabHPx} ${ox},${oy + slabHPx} ${ox},${oy + drawH} ${ox + drawW},${oy + drawH} ${ox + drawW},${oy + slabHPx} ${ox + drawW + slabExtPx},${oy + slabHPx}`}
          />
        </g>
      )}

      {/* Two-piece seismic beam stirrup (U-stirrup dual 135° hooks + top cap tie 135°/90°) & crossties */}
      {layers.stirrup && (
        <g
          fill="none"
          stroke={elevColors.stirrup}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={uStirrupPath} strokeWidth={swStirrup} />
          <path d={capTiePath} strokeWidth={swStirrup * 0.92} />
          {crosstiesPath && <path d={crosstiesPath} strokeWidth={swStirrup * 0.9} />}
        </g>
      )}

      {/* Bright red solid filled longitudinal main rebar dots */}
      {layers.rebar && (
        <g fill={elevColors.rebar} stroke="none">
          {top1Xs.map((x, i) => (
            <circle key={`t1-${i}`} cx={x} cy={yTop1} r={rTop1} />
          ))}
          {top2Xs.map((x, i) => (
            <circle key={`t2-${i}`} cx={x} cy={yTop2} r={rTop2} />
          ))}
          {bot1Xs.map((x, i) => (
            <circle key={`b1-${i}`} cx={x} cy={yBot1} r={rBot1} />
          ))}
          {bot2Xs.map((x, i) => (
            <circle key={`b2-${i}`} cx={x} cy={yBot2} r={rBot2} />
          ))}
          {hasWaistBars && (
            <>
              <circle cx={ox + insetPx + rWaist + barSeatPad} cy={oy + drawH / 2} r={rWaist} />
              <circle cx={ox + drawW - insetPx - rWaist - barSeatPad} cy={oy + drawH / 2} r={rWaist} />
            </>
          )}
        </g>
      )}

      {/* Green 45° architectural tick-slash dimensions: width b at bottom & rotated -90° depth h on right */}
      {layers.dim && (
        <g stroke={elevColors.stirrup} fill="none" strokeLinecap="round">
          <g strokeWidth={swDim}>
            {/* Bottom width b */}
            <line x1={ox} y1={oy + drawH + extGapPx} x2={ox} y2={yDimBot + extOverPx} />
            <line x1={ox + drawW} y1={oy + drawH + extGapPx} x2={ox + drawW} y2={yDimBot + extOverPx} />
            <line x1={ox - dimOverPx} y1={yDimBot} x2={ox + drawW + dimOverPx} y2={yDimBot} />

            {/* Right depth h */}
            <line x1={xDimRightExt} y1={oy} x2={xDimRight + extOverPx} y2={oy} />
            <line x1={xDimRightExt} y1={oy + drawH} x2={xDimRight + extOverPx} y2={oy + drawH} />
            <line x1={xDimRight} y1={oy - dimOverPx} x2={xDimRight} y2={oy + drawH + dimOverPx} />
          </g>
          {/* 45° diagonal tick slashes (斜線) */}
          <g strokeWidth={swTick}>
            <line x1={ox - tickPx} y1={yDimBot + tickPx} x2={ox + tickPx} y2={yDimBot - tickPx} />
            <line x1={ox + drawW - tickPx} y1={yDimBot + tickPx} x2={ox + drawW + tickPx} y2={yDimBot - tickPx} />
            <line x1={xDimRight - tickPx} y1={oy + tickPx} x2={xDimRight + tickPx} y2={oy - tickPx} />
            <line x1={xDimRight - tickPx} y1={oy + drawH + tickPx} x2={xDimRight + tickPx} y2={oy + drawH - tickPx} />
          </g>
        </g>
      )}

      {layers.text && (
        <g>
          {/* Pure numeric width & depth dimension text in green */}
          <text
            x={ox + drawW / 2}
            y={yDimBot - 3.2 * scale}
            textAnchor="middle"
            fill={elevColors.stirrup}
            fontSize={dimFsPx}
            fontWeight="500"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            {b}
          </text>
          <text
            x={rightNumX}
            y={rightNumY}
            textAnchor="middle"
            dominantBaseline="central"
            transform={`rotate(-90, ${rightNumX}, ${rightNumY})`}
            fill={elevColors.stirrup}
            fontSize={dimFsPx}
            fontWeight="500"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            {h}
          </text>

          {/* Concise metric rebar & stirrup callouts below bottom dimension */}
          <text
            x={visualCx}
            y={yDimBot + 13.5 * annotScale}
            textAnchor="middle"
            fill={elevColors.stirrup}
            fontSize={metaFs}
            fontWeight="500"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            上 {topLabel} · 下 {botLabel}
          </text>
          <text
            x={visualCx}
            y={yDimBot + 26.5 * annotScale}
            textAnchor="middle"
            fill={elevColors.title}
            fontSize={metaFs * 0.94}
            fontWeight="500"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
          >
            {positionTag} · 箍筋 {stirrupNote}
            {hasWaistBars ? ' · 腰筋' : ''}
          </text>
        </g>
      )}
    </g>
  );
};

export interface CadEntityOverride {
  dx?: number;
  dy?: number;
  color?: string;
  strokeWidth?: number;
  fontSize?: number;
  text?: string;
  deleted?: boolean;
}

export interface CadMarkupLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  strokeWidth: number;
}

export interface CadMarkupText {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export interface CadMeasurement {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  distCm: number;
  dxCm: number;
  dyCm: number;
  angleDeg: number;
}

export interface CadSheetEdits {
  entityOverrides: Record<string, CadEntityOverride>;
  userLines: CadMarkupLine[];
  userTexts: CadMarkupText[];
  measurements: CadMeasurement[];
}

export const EMPTY_CAD_SHEET_EDITS: CadSheetEdits = {
  entityOverrides: {},
  userLines: [],
  userTexts: [],
  measurements: [],
};

export const BEAM_SECTION_COL_XS: [number, number, number] = [395, 765, 1135];

export interface BeamSectionSheetRowLayout {
  beam: BeamRebarDesignResult;
  /** Exact Y coordinate of beam concrete top slab edge (used by both renderer and OSNAP) */
  topY: number;
  /** Y coordinate of crisp horizontal row divider line directly above the beam top slab */
  rowTopRuleY: number;
  rowHeight: number;
  effectivePxPerCm: number;
  drawW: number;
  drawH: number;
}

export interface BeamSectionSheetPage {
  pageIndex: number;
  totalPages: number;
  rows: BeamSectionSheetRowLayout[];
  headerTopY: number;
  headerBottomY: number;
  beamRangeLabel: string;
  /** Exact beam web center X for the 3 columns [起點 I, 中點 M, 終點 J] */
  colXs: [number, number, number];
  /** Table column boundaries [leftEdge, idDivider, col12Divider, col23Divider, rightEdge] */
  tableColBounds: [number, number, number, number, number];
  drawingBounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Sort beams by story, then section (G -> B -> b & b×h), then numeric member ID (桿件編號) */
export function sortBeamDesignsById(
  beams: BeamRebarDesignResult[],
  storyOrder?: string[]
): BeamRebarDesignResult[] {
  const storyRank = new Map<string, number>();
  storyOrder?.forEach((s, i) => storyRank.set(s, i));
  return [...beams].sort((a, b) => compareBeamDesignsBySectionAndMember(a, b, storyRank));
}

/**
 * Automatically packs all beam cross-sections (grouped by Beam ID and classified into
 * 起點(左端 I) / 中點(跨中 M) / 終點(右端 J)) into 1 or more ISO sheets at TRUE scale
 * (exact real-world cm × pxPerCm, never shrunk).
 */
export function buildBeamSectionSheets(
  beams: BeamRebarDesignResult[],
  sheetSize: Rc05SheetSize = 'A1',
  drawingScale: Rc05DrawingScale = 20,
  storyOrder?: string[]
): BeamSectionSheetPage[] {
  const sorted = sortBeamDesignsById(beams, storyOrder);
  const frameSpec = RC05_SHEET_FRAMES[sheetSize];
  const borderInset = Math.round((frameSpec.marginMm / frameSpec.widthMm) * 1400);
  const innerInset = borderInset + 8;
  const basePxPerCm = getPxPerCm(sheetSize, drawingScale);
  const annotScale = Math.max(0.38, Math.min(1.85, basePxPerCm / 0.8323));

  const leftEdge = innerInset + 14;
  const sheetRightEdge = 1400 - innerInset - 14;
  const headerTopY = innerInset + 10;
  const headerH = Math.max(30, Math.min(54, Math.round(42 * Math.max(0.72, Math.min(1.2, annotScale)))));
  const headerBottomY = headerTopY + headerH;
  const contentStartY = headerBottomY;
  const maxContentY = 816;
  const availH = Math.max(200, maxContentY - contentStartY);

  if (sorted.length === 0) {
    const idDiv = leftEdge + 170;
    const cw = Math.floor((sheetRightEdge - idDiv) / 3);
    return [
      {
        pageIndex: 0,
        totalPages: 1,
        rows: [],
        headerTopY,
        headerBottomY,
        beamRangeLabel: '',
        colXs: [idDiv + cw * 0.5, idDiv + cw * 1.5, idDiv + cw * 2.5],
        tableColBounds: [leftEdge, idDiv, idDiv + cw, idDiv + cw * 2, sheetRightEdge],
        drawingBounds: { minX: innerInset, minY: innerInset, maxX: 1400 - innerInset, maxY: 850 },
      },
    ];
  }

  // Exact true scale: NEVER clamp or auto-shrink effectivePxPerCm
  const idColW = Math.max(125, Math.min(200, Math.round(168 * Math.max(0.75, Math.min(1.2, annotScale)))));
  const idColDividerX = leftEdge + idColW;

  let maxLeftSpanPx = 0;
  let maxRightSpanPx = 0;
  for (const beam of sorted) {
    const g = getBeamSectionGeomCm(beam.b, beam.h);
    const lSpan = (beam.b / 2 + g.slabExt) * basePxPerCm;
    const rSpan = (beam.b / 2 + g.slabExt + g.dimRightOff + g.extOver) * basePxPerCm;
    if (lSpan > maxLeftSpanPx) maxLeftSpanPx = lSpan;
    if (rSpan > maxRightSpanPx) maxRightSpanPx = rSpan;
  }

  const minTextColW = Math.ceil(156 * annotScale);
  const neededColW = Math.ceil(Math.max(maxLeftSpanPx + maxRightSpanPx + 28 * annotScale, minTextColW));
  const availTableW = Math.max(300, sheetRightEdge - idColDividerX);
  const secColW = Math.max(neededColW, Math.floor(availTableW / 3));
  const tableRightX = idColDividerX + secColW * 3;
  const tableColBounds: [number, number, number, number, number] = [
    leftEdge,
    idColDividerX,
    idColDividerX + secColW,
    idColDividerX + secColW * 2,
    tableRightX,
  ];

  // Shift beam web center slightly left inside each cell so (beam + right-side h dimension) is visually centered
  const rightBiasPx = (maxRightSpanPx - maxLeftSpanPx) / 2;
  const colXs: [number, number, number] = [
    Math.round(idColDividerX + secColW * 0.5 - rightBiasPx),
    Math.round(idColDividerX + secColW * 1.5 - rightBiasPx),
    Math.round(idColDividerX + secColW * 2.5 - rightBiasPx),
  ];

  const rawPages: Array<
    Array<{
      beam: BeamRebarDesignResult;
      topPad: number;
      rowHeight: number;
      effectivePxPerCm: number;
      drawW: number;
      drawH: number;
    }>
  > = [];
  let currentRows: Array<{
    beam: BeamRebarDesignResult;
    topPad: number;
    rowHeight: number;
    effectivePxPerCm: number;
    drawW: number;
    drawH: number;
  }> = [];
  let usedH = 0;

  for (const beam of sorted) {
    const effectivePxPerCm = basePxPerCm;
    const g = getBeamSectionGeomCm(beam.b, beam.h);
    const drawW = beam.b * effectivePxPerCm;
    const drawH = beam.h * effectivePxPerCm;
    const topPad = Math.max(5, Math.round(7.5 * effectivePxPerCm));
    const dimBotH = (g.dimBotOff + g.extOver) * effectivePxPerCm;
    const footerTextH = Math.ceil(36 * annotScale);
    const botPad = Math.ceil(8 * annotScale);
    const rowHeight = Math.ceil(topPad + drawH + dimBotH + footerTextH + botPad);

    if (currentRows.length > 0 && usedH + rowHeight > availH) {
      rawPages.push(currentRows);
      currentRows = [{ beam, topPad, rowHeight, effectivePxPerCm, drawW, drawH }];
      usedH = rowHeight;
    } else {
      currentRows.push({ beam, topPad, rowHeight, effectivePxPerCm, drawW, drawH });
      usedH += rowHeight;
    }
  }
  if (currentRows.length > 0) {
    rawPages.push(currentRows);
  }

  const totalPages = rawPages.length;
  return rawPages.map((pageRows, pageIndex) => {
    let cursorY = contentStartY;

    const laidOutRows: BeamSectionSheetRowLayout[] = pageRows.map((r) => {
      const row: BeamSectionSheetRowLayout = {
        beam: r.beam,
        rowTopRuleY: cursorY,
        topY: cursorY + r.topPad,
        rowHeight: r.rowHeight,
        effectivePxPerCm: r.effectivePxPerCm,
        drawW: r.drawW,
        drawH: r.drawH,
      };
      cursorY += r.rowHeight;
      return row;
    });

    const first = pageRows[0].beam;
    const last = pageRows[pageRows.length - 1].beam;
    const beamRangeLabel =
      pageRows.length === 1
        ? formatStoryMemberLabel(first.story, first.label)
        : `${stripStoryPrefixFromLabel(first.story, first.label)} ~ ${stripStoryPrefixFromLabel(last.story, last.label)}`;

    const rightMostX = Math.max(1400 - innerInset, tableRightX + 14);
    const bottomMostY = Math.max(848, cursorY + 34);

    return {
      pageIndex,
      totalPages,
      rows: laidOutRows,
      headerTopY,
      headerBottomY,
      beamRangeLabel,
      colXs,
      tableColBounds,
      drawingBounds: {
        minX: innerInset,
        minY: headerTopY,
        maxX: rightMostX,
        maxY: bottomMostY,
      },
    };
  });
}

export interface Rc05CanvasBounds {
  viewBox: { x: number; y: number; w: number; h: number };
  drawingBounds: { minX: number; minY: number; maxX: number; maxY: number };
  overflowsSheet: boolean;
}

export function computeRc05CanvasBounds(args: {
  design: RebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointAxisLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
  allBeamDesigns?: BeamRebarDesignResult[];
  storyOrder?: string[];
  sectionSheetIndex?: number;
  beamStyle?: Rc05BeamStyle;
  beamViewMode?: Rc05BeamViewMode;
  sheetSize?: Rc05SheetSize;
  drawingScale?: Rc05DrawingScale;
  params?: ConcreteDesignParams;
  showBorder?: boolean;
}): Rc05CanvasBounds {
  const {
    design,
    continuousSpans,
    continuousJointSupports,
    continuousJointLabels,
    continuousJointAxisLabels,
    continuousJointWidthsCm,
    stackedElevationRows,
    allBeamDesigns,
    storyOrder,
    sectionSheetIndex = 0,
    beamStyle = 'girder',
    beamViewMode = 'elevation',
    sheetSize = 'A1',
    drawingScale = 20,
    params,
    showBorder = true,
  } = args;

  const frameSpec = RC05_SHEET_FRAMES[sheetSize];
  const borderInset = Math.round((frameSpec.marginMm / frameSpec.widthMm) * 1400);
  const innerInset = borderInset + 8;
  const pxPerCm = getPxPerCm(sheetSize, drawingScale);

  let drawingBounds = { minX: innerInset, minY: innerInset, maxX: 1400 - innerInset, maxY: 850 };

  if (design.kind === 'beam') {
    if (beamViewMode === 'sections') {
      const sourceBeams =
        allBeamDesigns && allBeamDesigns.length > 0
          ? allBeamDesigns
          : continuousSpans && continuousSpans.length >= 2
          ? continuousSpans
          : [design];
      const pages = buildBeamSectionSheets(sourceBeams, sheetSize, drawingScale, storyOrder);
      const safeIdx = Math.max(0, Math.min(sectionSheetIndex, Math.max(0, pages.length - 1)));
      if (pages[safeIdx]) {
        drawingBounds = pages[safeIdx].drawingBounds;
      }
    } else {
      const resolvedRows =
        stackedElevationRows && stackedElevationRows.length > 0
          ? stackedElevationRows
          : buildFallbackElevationRows(
              design,
              continuousSpans,
              continuousJointSupports,
              continuousJointLabels,
              continuousJointAxisLabels,
              continuousJointWidthsCm,
              storyOrder
            );
      const layout = computeBeamElevationLayout(design, resolvedRows, innerInset, pxPerCm, params, beamStyle);
      drawingBounds = layout.drawingBounds;
    }
  } else {
    const colLayout = computeColumnTrueScaleLayout(design, pxPerCm);
    drawingBounds = colLayout.drawingBounds;
  }

  const overflowsSheet =
    drawingBounds.minX < innerInset - 2 ||
    drawingBounds.maxX > 1400 - innerInset + 2 ||
    drawingBounds.minY < innerInset - 2 ||
    drawingBounds.maxY > 852;

  const pad = Math.max(28, Math.round(36 * Math.max(0.5, Math.min(1.8, pxPerCm / 0.8323))));
  const minX = showBorder ? Math.min(0, drawingBounds.minX - pad) : drawingBounds.minX - pad;
  const maxX = showBorder ? Math.max(1400, drawingBounds.maxX + pad) : drawingBounds.maxX + pad;
  const minY = showBorder ? Math.min(0, drawingBounds.minY - pad) : drawingBounds.minY - pad;
  const maxY = showBorder ? Math.max(960, drawingBounds.maxY + pad) : drawingBounds.maxY + pad;

  return {
    viewBox: {
      x: Math.floor(minX),
      y: Math.floor(minY),
      w: Math.ceil(Math.max(200, maxX - minX)),
      h: Math.ceil(Math.max(150, maxY - minY)),
    },
    drawingBounds,
    overflowsSheet,
  };
}

interface Rc05RebarSheetSvgProps {
  design: RebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointAxisLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
  allBeamDesigns?: BeamRebarDesignResult[];
  storyOrder?: string[];
  sectionSheetIndex?: number;
  sectionScopeLabel?: string;
  params: ConcreteDesignParams;
  modelName: string;
  layers: Rc05LayerVisibility;
  beamStyle?: Rc05BeamStyle;
  beamViewMode?: Rc05BeamViewMode;
  theme?: Rc05ColorTheme;
  sheetSize?: Rc05SheetSize;
  drawingScale?: Rc05DrawingScale;
  showGrid?: boolean;
  showLineweight?: boolean;
  entityOverrides?: Record<string, CadEntityOverride>;
  readonlyMarkups?: Omit<CadSheetEdits, 'entityOverrides'>;
  overlayContent?: React.ReactNode;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

export const Rc05RebarSheetSvg: React.FC<Rc05RebarSheetSvgProps> = ({
  design,
  continuousSpans,
  continuousJointSupports,
  continuousJointLabels,
  continuousJointAxisLabels,
  continuousJointWidthsCm,
  stackedElevationRows,
  allBeamDesigns,
  storyOrder,
  sectionSheetIndex = 0,
  sectionScopeLabel,
  params,
  modelName,
  layers,
  beamStyle = 'girder',
  beamViewMode = 'elevation',
  theme = 'cadDark',
  sheetSize = 'A1',
  drawingScale = 20,
  showGrid = true,
  showLineweight = true,
  entityOverrides,
  readonlyMarkups,
  overlayContent,
  svgRef,
}) => {
  const internalSvgRef = useRef<SVGSVGElement | null>(null);
  const resolvedSvgRef = svgRef ?? internalSvgRef;
  const pal = PALETTES[theme];
  const todayStr = new Date().toISOString().slice(0, 10);
  const frameSpec = RC05_SHEET_FRAMES[sheetSize];
  const borderInset = Math.round((frameSpec.marginMm / frameSpec.widthMm) * 1400);
  const innerInset = borderInset + 8;
  const pxPerCm = getPxPerCm(sheetSize, drawingScale);
  const scaleLabel = `1:${drawingScale}`;

  const sectionBeamsSource: BeamRebarDesignResult[] =
    design.kind === 'beam'
      ? allBeamDesigns && allBeamDesigns.length > 0
        ? allBeamDesigns
        : continuousSpans && continuousSpans.length >= 2
        ? continuousSpans
        : [design]
      : [];

  const sectionSheets =
    design.kind === 'beam' && beamViewMode === 'sections'
      ? buildBeamSectionSheets(sectionBeamsSource, sheetSize, drawingScale, storyOrder)
      : [];
  const safeSectionPageIdx =
    sectionSheets.length > 0 ? Math.max(0, Math.min(sectionSheetIndex, sectionSheets.length - 1)) : 0;
  const activeSectionPage = sectionSheets[safeSectionPageIdx] ?? null;

  const canvasBounds = computeRc05CanvasBounds({
    design,
    continuousSpans,
    continuousJointSupports,
    continuousJointLabels,
    continuousJointAxisLabels,
    continuousJointWidthsCm,
    stackedElevationRows,
    allBeamDesigns,
    storyOrder,
    sectionSheetIndex: safeSectionPageIdx,
    beamStyle,
    beamViewMode,
    sheetSize,
    drawingScale,
    params,
    showBorder: layers.border,
  });
  const vb = canvasBounds.viewBox;
  const isBeamSheet = design.kind === 'beam';
  const canvasBgFill = isBeamSheet ? BEAM_ELEV_COLORS[theme].bg : pal.bg;

  // Compute effective f'c, fy, fys displayed on this sheet's title block directly from rendered members
  const sheetDisplayedDesigns: RebarDesignResult[] =
    design.kind === 'beam'
      ? beamViewMode === 'sections' && activeSectionPage && activeSectionPage.rows.length > 0
        ? activeSectionPage.rows.map((r) => r.beam)
        : stackedElevationRows && stackedElevationRows.length > 0
          ? stackedElevationRows.flatMap((r) => r.spans)
          : continuousSpans && continuousSpans.length >= 2
            ? continuousSpans
            : [design]
      : [design];
  const titleFcLabel = formatUniqueStrengthLabel(
    sheetDisplayedDesigns.map((d) => d.fc),
    params.fc
  );
  const titleFyLabel = formatUniqueStrengthLabel(
    sheetDisplayedDesigns.map((d) => d.fy),
    params.fy
  );
  const titleFysLabel = formatUniqueStrengthLabel(
    sheetDisplayedDesigns.map((d) => d.fyt),
    params.fyt
  );

  // Apply persisted entityOverrides directly when rendered standalone (e.g. inline preview after closing modal)
  useEffect(() => {
    const svg = resolvedSvgRef.current;
    if (!svg || !entityOverrides) return;
    const nodes = svg.querySelectorAll<SVGGraphicsElement>(
      'line, rect, path, circle, polygon, polyline, text'
    );
    let idx = 0;
    nodes.forEach((el) => {
      if (
        el.closest('defs') ||
        el.closest('[data-cad-overlay="true"]') ||
        el.getAttribute('data-cad-bg') === 'true'
      ) {
        return;
      }
      const id = `ent-${idx++}`;
      el.setAttribute('data-cad-id', id);
      const isText = el.tagName.toLowerCase() === 'text';
      if (!el.hasAttribute('data-orig-saved')) {
        el.setAttribute('data-orig-saved', '1');
        el.setAttribute('data-orig-transform', el.getAttribute('transform') || '');
        el.setAttribute('data-orig-fill', el.getAttribute('fill') || '');
        el.setAttribute('data-orig-text', isText ? el.textContent || '' : '');
        el.setAttribute('data-orig-display', el.style.display || '');
      } else {
        if (el.getAttribute('data-cad-transform-overridden') !== '1') {
          el.setAttribute('data-orig-transform', el.getAttribute('transform') || '');
        }
        el.setAttribute('data-orig-fill', el.getAttribute('fill') || '');
        if (isText && el.getAttribute('data-cad-text-overridden') !== '1') {
          el.setAttribute('data-orig-text', el.textContent || '');
        }
      }
      const origTransform = el.getAttribute('data-orig-transform') || '';
      const origFill = el.getAttribute('data-orig-fill') || '';
      const origText = el.getAttribute('data-orig-text') || '';
      const origDisplay = el.getAttribute('data-orig-display') || '';
      const ov = entityOverrides[id];

      if (ov?.deleted) {
        el.style.display = 'none';
        return;
      }
      el.style.display = origDisplay;

      const dx = ov?.dx ?? 0;
      const dy = ov?.dy ?? 0;
      if (dx !== 0 || dy !== 0) {
        el.setAttribute('data-cad-transform-overridden', '1');
        const prefix = origTransform ? `${origTransform} ` : '';
        el.setAttribute('transform', `${prefix}translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`);
      } else if (el.getAttribute('data-cad-transform-overridden') === '1') {
        el.removeAttribute('data-cad-transform-overridden');
        if (origTransform) {
          el.setAttribute('transform', origTransform);
        } else {
          el.removeAttribute('transform');
        }
      }

      if (ov?.color) {
        if (isText) {
          el.style.fill = ov.color;
        } else {
          el.style.stroke = ov.color;
          if ((el.tagName.toLowerCase() === 'polygon' || el.tagName.toLowerCase() === 'circle') && origFill && origFill !== 'none') {
            el.style.fill = ov.color;
          }
        }
      } else {
        el.style.stroke = '';
        el.style.fill = '';
      }

      if (ov?.strokeWidth !== undefined && !isText) {
        el.style.setProperty('stroke-width', `${ov.strokeWidth}px`, 'important');
      } else {
        el.style.removeProperty('stroke-width');
      }

      if (isText) {
        if (ov?.text !== undefined) {
          el.setAttribute('data-cad-text-overridden', '1');
          el.textContent = ov.text;
        } else if (el.getAttribute('data-cad-text-overridden') === '1') {
          el.removeAttribute('data-cad-text-overridden');
          el.textContent = origText;
        }
        el.style.fontSize = ov?.fontSize !== undefined ? `${ov.fontSize}px` : '';
      }
    });
  }, [
    resolvedSvgRef,
    entityOverrides,
    design,
    params,
    beamStyle,
    beamViewMode,
    sheetSize,
    drawingScale,
    sectionSheetIndex,
    allBeamDesigns,
    theme,
    layers,
    showGrid,
  ]);

  return (
    <svg
      ref={resolvedSvgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      preserveAspectRatio="xMidYMid meet"
      className="w-full h-full select-none block"
      style={{ backgroundColor: canvasBgFill }}
    >
      {/* Subtle CAD Background Grid (unclipped true-scale model space) */}
      <defs>
        <pattern id={`rc05-grid-${theme}`} width="28" height="28" patternUnits="userSpaceOnUse">
          <path d="M 28 0 L 0 0 0 28" fill="none" stroke={pal.grid} strokeWidth="0.55" />
        </pattern>
      </defs>
      {!showLineweight && (
        <style>{`.rc05-cad-thin line, .rc05-cad-thin path, .rc05-cad-thin rect, .rc05-cad-thin polyline, .rc05-cad-thin circle { stroke-width: 0.85px !important; vector-effect: non-scaling-stroke; }`}</style>
      )}
      <rect data-cad-bg="true" x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill={canvasBgFill} />
      {showGrid && (
        <rect
          data-cad-bg="true"
          x={vb.x}
          y={vb.y}
          width={vb.w}
          height={vb.h}
          fill={`url(#rc05-grid-${theme})`}
          opacity={isBeamSheet ? 0.35 : 1}
        />
      )}

      {/* Outer Yellow & Inner Green RC05 Sheet Border + Dividers */}
      {layers.border && (
        <g fill="none">
          {/* Outer trim / yellow border */}
          <rect
            x={borderInset}
            y={borderInset}
            width={1400 - borderInset * 2}
            height={960 - borderInset * 2}
            stroke={pal.borderOuter}
            strokeWidth="1.8"
          />
          {/* Inner green border */}
          <rect
            x={innerInset}
            y={innerInset}
            width={1400 - innerInset * 2}
            height={960 - innerInset * 2}
            stroke={pal.borderInner}
            strokeWidth="1.0"
          />
          {/* ISO Drawing Zone Grid Ticks & Labels (A0/A1/A2) */}
          {frameSpec.showZoneGrid && (
            <g>
              {[1, 2, 3, 4, 5].map((i) => {
                const gx = innerInset + ((1400 - innerInset * 2) * i) / 6;
                return (
                  <g key={`gx-${i}`}>
                    <line x1={gx} y1={borderInset} x2={gx} y2={innerInset} stroke={pal.borderInner} strokeWidth="1.0" />
                    <line x1={gx} y1={960 - innerInset} x2={gx} y2={960 - borderInset} stroke={pal.borderInner} strokeWidth="1.0" />
                  </g>
                );
              })}
              {[1, 2, 3].map((i) => {
                const gy = innerInset + ((960 - innerInset * 2) * i) / 4;
                return (
                  <g key={`gy-${i}`}>
                    <line x1={borderInset} y1={gy} x2={innerInset} y2={gy} stroke={pal.borderInner} strokeWidth="1.0" />
                    <line x1={1400 - innerInset} y1={gy} x2={1400 - borderInset} y2={gy} stroke={pal.borderInner} strokeWidth="1.0" />
                  </g>
                );
              })}
              {['1', '2', '3', '4', '5', '6'].map((num, idx) => (
                <text
                  key={`gz-t-${num}`}
                  x={innerInset + ((1400 - innerInset * 2) * (idx + 0.5)) / 6}
                  y={borderInset + 6.8}
                  textAnchor="middle"
                  fill={pal.textSub}
                  fontSize="7.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {num}
                </text>
              ))}
              {['A', 'B', 'C', 'D'].map((ch, idx) => (
                <text
                  key={`gz-l-${ch}`}
                  x={borderInset + 4}
                  y={innerInset + ((960 - innerInset * 2) * (idx + 0.5)) / 4 + 2.5}
                  textAnchor="middle"
                  fill={pal.textSub}
                  fontSize="7.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {ch}
                </text>
              ))}
            </g>
          )}
          {/* Bottom title block top line */}
          <line x1={innerInset} y1="852" x2={1400 - innerInset} y2="852" stroke={pal.borderOuter} strokeWidth="1.4" />
          {/* Title block internal columns */}
          <line x1="360" y1="852" x2="360" y2={960 - innerInset} stroke={pal.borderInner} strokeWidth="0.9" />
          <line x1="740" y1="852" x2="740" y2={960 - innerInset} stroke={pal.borderInner} strokeWidth="0.9" />
          <line x1="1060" y1="852" x2="1060" y2={960 - innerInset} stroke={pal.borderInner} strokeWidth="0.9" />
          <line x1="1250" y1="852" x2="1250" y2={960 - innerInset} stroke={pal.borderInner} strokeWidth="0.9" />
          <line x1="360" y1="897" x2={1400 - innerInset} y2="897" stroke={pal.borderInner} strokeWidth="0.8" />
        </g>
      )}

      {/* Main Content: Beam or Column (drawn to true real-world dimensions × pxPerCm, never shrunk or clipped) */}
      <g className={showLineweight ? undefined : 'rc05-cad-thin'}>
        {design.kind === 'beam' ? (
          <Rc05BeamContent
            design={design}
            continuousSpans={continuousSpans}
            continuousJointSupports={continuousJointSupports}
            continuousJointLabels={continuousJointLabels}
            continuousJointAxisLabels={continuousJointAxisLabels}
            continuousJointWidthsCm={continuousJointWidthsCm}
            stackedElevationRows={stackedElevationRows}
            storyOrder={storyOrder}
            sectionPage={activeSectionPage}
            totalBeamCount={sectionBeamsSource.length}
            sectionScopeLabel={sectionScopeLabel}
            innerInset={innerInset}
            params={params}
            beamStyle={beamStyle}
            beamViewMode={beamViewMode}
            theme={theme}
            pal={pal}
            layers={layers}
            pxPerCm={pxPerCm}
            drawingScale={drawingScale}
            scaleLabel={scaleLabel}
          />
        ) : (
          <Rc05ColumnContent
            design={design}
            params={params}
            pal={pal}
            layers={layers}
            pxPerCm={pxPerCm}
            scaleLabel={scaleLabel}
          />
        )}
      </g>

      {/* RC05 Standard Title Block (Bottom Bar) */}
      {layers.border && layers.text && (
        <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif">
          {/* Col 1: Project / Model */}
          <text x="34" y="875" fill={pal.textSub} fontSize="11.5" fontWeight="600">
            工程 / 模型名稱
          </text>
          <text x="34" y="902" fill={pal.text} fontSize="16" fontWeight="700">
            {modelName.slice(0, 24)}
          </text>
          <text x="34" y="928" fill={pal.textSub} fontSize="11.5" fontWeight="500" fontFamily="JetBrains Mono, monospace">
            {design.kind === 'beam' && beamViewMode === 'sections' && activeSectionPage
              ? `${sectionScopeLabel || '全模型'} · 本張 ${activeSectionPage.rows.length} 支梁 (${activeSectionPage.beamRangeLabel})`
              : `${formatStoryMemberLabel(design.story, design.label, ' · ')} (${design.sectionLabel})`}
          </text>

          {/* Col 2: Code & Materials */}
          <text x="376" y="881" fill={pal.textSub} fontSize="12" fontWeight="600">
            設計規範：建築物混凝土結構設計規範 (112年修訂 · {params.seismicClass})
          </text>
          <text x="376" y="926" fill={pal.text} fontSize="11.2" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            f&apos;c={titleFcLabel} · fy={titleFyLabel} · fys={titleFysLabel} kgf/cm² · 保護層={params.cover}cm
          </text>

          {/* Col 3: Drawing Title */}
          <text x="756" y="872" fill={pal.textSub} fontSize="10.8" fontWeight="600">
            圖名 DRAWING TITLE
          </text>
          <text x="900" y="891" textAnchor="middle" fill={pal.text} fontSize="16.5" fontWeight="700">
            {design.kind === 'beam'
              ? beamViewMode === 'sections'
                ? '梁配筋橫斷面圖集'
                : beamStyle === 'girder'
                ? '大梁縱斷面配筋圖'
                : '小梁縱斷面配筋圖'
              : '柱鋼筋配置詳圖'}
          </text>
          <text
            x="900"
            y="926"
            textAnchor="middle"
            fill={pal.textSub}
            fontSize="11.8"
            fontWeight="500"
            fontFamily="JetBrains Mono, monospace"
          >
            {design.kind === 'beam' && beamViewMode === 'sections' && activeSectionPage
              ? `共 ${sectionBeamsSource.length} 支梁 · 第 ${activeSectionPage.pageIndex + 1} / ${activeSectionPage.totalPages} 張（依梁編號與梁端／中間分類）`
              : design.rebarSummaryText}
          </text>

          {/* Col 4: Drawing No. */}
          <text x="1074" y="872" fill={pal.textSub} fontSize="10.8" fontWeight="600">
            {design.kind === 'beam' && beamViewMode === 'sections' ? '圖號 / 張次' : '圖號 DWG NO.'}
          </text>
          <text
            x="1155"
            y="891"
            textAnchor="middle"
            fill={pal.titleAccent}
            fontSize="16"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            {design.kind === 'beam' && beamViewMode === 'sections' && activeSectionPage
              ? `S-${activeSectionPage.pageIndex + 1}/${activeSectionPage.totalPages}`
              : `S-${design.label}`}
          </text>
          <text x="1074" y="914" fill={pal.textSub} fontSize="10.8" fontWeight="600">
            出圖日期
          </text>
          <text
            x="1155"
            y="933"
            textAnchor="middle"
            fill={pal.text}
            fontSize="12"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {todayStr}
          </text>

          {/* Col 5: Sheet Size / Version / Scale */}
          <text x="1264" y="872" fill={pal.textSub} fontSize="10.8" fontWeight="600">
            圖框 / 版次
          </text>
          <text
            x="1316"
            y="891"
            textAnchor="middle"
            fill={pal.titleAccent}
            fontSize="14"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            {frameSpec.id} · V4.2
          </text>
          <text x="1264" y="914" fill={pal.textSub} fontSize="10.8" fontWeight="600">
            比例 SCALE
          </text>
          <text
            x="1316"
            y="933"
            textAnchor="middle"
            fill={pal.text}
            fontSize="12.5"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {scaleLabel}
          </text>
        </g>
      )}

      {/* Optional Interactive AutoCAD Overlay (User Lines, Text, Measurements) */}
      <g data-cad-overlay="true">
        {readonlyMarkups && (
          <g>
            {readonlyMarkups.userLines.map((ln) => (
              <line
                key={ln.id}
                x1={ln.x1}
                y1={ln.y1}
                x2={ln.x2}
                y2={ln.y2}
                stroke={ln.color}
                strokeWidth={ln.strokeWidth}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {readonlyMarkups.userTexts.map((t) => (
              <text
                key={t.id}
                x={t.x}
                y={t.y}
                fill={t.color}
                fontSize={t.fontSize}
                fontWeight="600"
                fontFamily="'Microsoft JhengHei', JetBrains Mono, sans-serif"
              >
                {t.text}
              </text>
            ))}
            {readonlyMarkups.measurements.map((m) => {
              const mx = (m.x1 + m.x2) / 2;
              const my = (m.y1 + m.y2) / 2;
              return (
                <g key={m.id}>
                  <line
                    x1={m.x1}
                    y1={m.y1}
                    x2={m.x2}
                    y2={m.y2}
                    stroke="#facc15"
                    strokeWidth="0.9"
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect x={mx - 42} y={my - 14} width="84" height="16" rx="2" fill="#0b101b" fillOpacity="0.9" stroke="#facc15" strokeWidth="0.6" />
                  <text x={mx} y={my - 3} textAnchor="middle" fill="#facc15" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                    {m.distCm.toFixed(1)} cm
                  </text>
                </g>
              );
            })}
          </g>
        )}
        {overlayContent}
      </g>
    </svg>
  );
};

interface BeamElevColors {
  bg: string;
  col: string;
  beam: string;
  rebar: string;
  stirrup: string;
  title: string;
}

const BEAM_ELEV_COLORS: Record<Rc05ColorTheme, BeamElevColors> = {
  cadDark: {
    bg: '#000000',
    col: '#ffff00',
    beam: '#ff00ff',
    rebar: '#ff0000',
    stirrup: '#00ff00',
    title: '#00ffff',
  },
  printLight: {
    bg: '#ffffff',
    col: '#b45309',
    beam: '#a21caf',
    rebar: '#dc2626',
    stirrup: '#15803d',
    title: '#0369a1',
  },
};

interface ComputedJointGeom {
  x: number;
  w: number;
  wCm: number;
  hasCol: boolean;
  label: string | null;
  axisLabel: string | null;
  /** Clamped visual slope (dx px per downward dy px) for lower column */
  lowerSlope: number;
  /** Clamped visual slope (dx px per upward dy px) for upper column */
  upperSlope: number;
}

interface ComputedSpanGeom {
  span: BeamRebarDesignResult;
  x: number;
  w: number;
  hPx: number;
  endCm: number;
  midCm: number;
  endPx: number;
  isSelected: boolean;
}

interface ComputedElevationRowLayout {
  row: BeamElevationRowData;
  beamTopY: number;
  maxBeamPxH: number;
  minBeamPxH: number;
  stubPx: number;
  contStubPx: number;
  axisBubbleR: number;
  axisBubbleCenterOffset: number;
  topCutDimOffset: number;
  botCutDimOffset: number;
  titleOffsetFromBeamBot: number;
  joints: ComputedJointGeom[];
  spans: ComputedSpanGeom[];
  totalLeftX: number;
  totalW: number;
}

export interface ComputedElevationSheetLayout {
  rows: ComputedElevationRowLayout[];
  pxPerCmX: number;
  pxPerCmY: number;
  annotScale: number;
  drawingBounds: { minX: number; minY: number; maxX: number; maxY: number };
}

function buildFallbackElevationRows(
  design: BeamRebarDesignResult,
  continuousSpans?: BeamRebarDesignResult[],
  continuousJointSupports?: boolean[],
  continuousJointLabels?: Array<string | null>,
  continuousJointAxisLabels?: Array<string | null>,
  continuousJointWidthsCm?: number[],
  storyOrder?: string[]
): BeamElevationRowData[] {
  const spans =
    continuousSpans && continuousSpans.length >= 2 ? continuousSpans : [design];
  const nSpans = spans.length;
  const defaultColW = Math.max(50, Math.round((design.b * 1.25) / 5) * 5);
  const jointSupports = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (i === 0 || i === nSpans) return true;
    return continuousJointSupports && continuousJointSupports.length === nSpans + 1
      ? Boolean(continuousJointSupports[i])
      : true;
  });
  const jointLabels = Array.from({ length: nSpans + 1 }, (_, i) =>
    continuousJointLabels && continuousJointLabels.length === nSpans + 1
      ? continuousJointLabels[i]
      : null
  );
  const jointAxisLabels = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (continuousJointAxisLabels && continuousJointAxisLabels.length === nSpans + 1 && continuousJointAxisLabels[i]) {
      return continuousJointAxisLabels[i];
    }
    if (i < nSpans && spans[i].leftColAxisLabel) return spans[i].leftColAxisLabel!;
    if (i > 0 && spans[i - 1].rightColAxisLabel) return spans[i - 1].rightColAxisLabel!;
    return null;
  });
  const jointWidthsCm = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (!jointSupports[i]) return 0;
    if (
      continuousJointWidthsCm &&
      continuousJointWidthsCm.length === nSpans + 1 &&
      continuousJointWidthsCm[i] > 0
    ) {
      return continuousJointWidthsCm[i];
    }
    if (i < nSpans && spans[i].leftColWidthCm && spans[i].leftColWidthCm! > 0) {
      return spans[i].leftColWidthCm!;
    }
    if (i > 0 && spans[i - 1].rightColWidthCm && spans[i - 1].rightColWidthCm! > 0) {
      return spans[i - 1].rightColWidthCm!;
    }
    return defaultColW;
  });

  const jointLowerSlopes = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (i < nSpans && spans[i].leftColLowerSlope) return spans[i].leftColLowerSlope!;
    if (i > 0 && spans[i - 1].rightColLowerSlope) return spans[i - 1].rightColLowerSlope!;
    return 0;
  });
  const jointUpperSlopes = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (i < nSpans && spans[i].leftColUpperSlope) return spans[i].leftColUpperSlope!;
    if (i > 0 && spans[i - 1].rightColUpperSlope) return spans[i - 1].rightColUpperSlope!;
    return 0;
  });

  return [
    {
      story: design.story,
      elevation: 0,
      isTopStory: isTopRoofStory(design.story, storyOrder),
      isActiveStory: true,
      spans,
      jointSupports,
      jointLabels,
      jointAxisLabels,
      jointWidthsCm,
      jointLowerSlopes,
      jointUpperSlopes,
      leftContinues: spans[0]?.leftContinues,
      rightContinues: spans[nSpans - 1]?.rightContinues,
    },
  ];
}

export function computeBeamElevationLayout(
  design: BeamRebarDesignResult,
  inputRows: BeamElevationRowData[],
  innerInset: number,
  pxPerCm: number,
  params?: Pick<ConcreteDesignParams, 'beamDetailing'>,
  beamStyle: Rc05BeamStyle = 'girder'
): ComputedElevationSheetLayout {
  const safeRows = inputRows.length > 0 ? inputRows : buildFallbackElevationRows(design);
  const rowCount = safeRows.length;

  // EXACT TRUE ISOTROPIC SCALE: 1 cm real === pxPerCm SVG units in BOTH X and Y (never auto-shrunk!)
  const pxPerCmX = pxPerCm;
  const pxPerCmY = pxPerCm;
  const annotScale = Math.max(0.32, Math.min(1.65, pxPerCm / 0.8323));

  const usableTop = innerInset + 16;
  const usableBottom = 842;
  const usableH = usableBottom - usableTop;
  const rowGap = Math.max(10, 22 * annotScale);

  const flagFsBase = Math.max(3.8, Math.min(16, 11.2 * annotScale));
  const flagRowStep = flagFsBase + 2.5 * annotScale;
  const titleFsBase = Math.max(5.5, Math.min(22, 15 * annotScale));
  const axisBubbleR = Math.max(5.0, Math.min(18, 12.5 * annotScale));

  interface PreRowMeta {
    row: BeamElevationRowData;
    nSpans: number;
    jointSupports: boolean[];
    jointWidthsCm: number[];
    jointWidthsPx: number[];
    jointAxisLabels: Array<string | null>;
    jointLowerSlopesDraw: number[];
    jointUpperSlopesDraw: number[];
    totalW: number;
    adjustedLeftX: number;
    maxBeamPxH: number;
    minBeamPxH: number;
    stubPx: number;
    contStubPx: number;
    axisBubbleCenterOffset: number;
    topCutDimOffset: number;
    botCutDimOffset: number;
    titleOffsetFromBeamBot: number;
    topReserve: number;
    botReserve: number;
    leftOverhang: number;
    rightOverhang: number;
  }

  const preRows: PreRowMeta[] = safeRows.map((row) => {
    const nSpans = row.spans.length;
    const defColW = Math.max(50, Math.round(((row.spans[0]?.b || design.b) * 1.25) / 5) * 5);
    const jointSupports = Array.from({ length: nSpans + 1 }, (_, i) =>
      i === 0 || i === nSpans ? true : Boolean(row.jointSupports[i] ?? true)
    );
    const jointWidthsCm = Array.from({ length: nSpans + 1 }, (_, i) => {
      if (!jointSupports[i]) return 0;
      if (row.jointWidthsCm[i] && row.jointWidthsCm[i] > 0) return row.jointWidthsCm[i];
      if (i < nSpans && row.spans[i].leftColWidthCm && row.spans[i].leftColWidthCm! > 0) {
        return row.spans[i].leftColWidthCm!;
      }
      if (i > 0 && row.spans[i - 1].rightColWidthCm && row.spans[i - 1].rightColWidthCm! > 0) {
        return row.spans[i - 1].rightColWidthCm!;
      }
      return defColW;
    });

    const jointAxisLabels = Array.from({ length: nSpans + 1 }, (_, i) => {
      if (!jointSupports[i]) return null;
      if (row.jointAxisLabels?.[i]) return row.jointAxisLabels[i];
      if (i < nSpans && row.spans[i].leftColAxisLabel) return row.spans[i].leftColAxisLabel!;
      if (i > 0 && row.spans[i - 1].rightColAxisLabel) return row.spans[i - 1].rightColAxisLabel!;
      return null;
    });

    // True-scale joint widths & span widths (NO artificial min clamping that distorts geometry)
    const jointWidthsPx = jointWidthsCm.map((wCm, i) =>
      jointSupports[i] ? wCm * pxPerCmX : 0
    );
    const totalSpanPx = row.spans.reduce((acc, s) => acc + Math.max(s.lengthCm, 50) * pxPerCmX, 0);
    const totalW = totalSpanPx + jointWidthsPx.reduce((acc, w) => acc + w, 0);

    const maxBeamCm = Math.max(...row.spans.map((s) => s.h), 30);
    const maxBeamPxH = Math.max(...row.spans.map((s) => s.h * pxPerCmY), 10 * pxPerCmY);
    const minBeamPxH = Math.min(...row.spans.map((s) => s.h * pxPerCmY), maxBeamPxH);
    const stubPx = Math.max(22, Math.min(48, maxBeamCm * 0.45)) * pxPerCmY;
    const contStubPx =
      Math.max(18, Math.min(30, Math.min(jointWidthsCm[0] || defColW, jointWidthsCm[nSpans] || defColW) * 0.35)) *
      pxPerCmX;

    const resolveJointSlope = (idx: number, which: 'lower' | 'upper'): number => {
      const arr = which === 'lower' ? row.jointLowerSlopes : row.jointUpperSlopes;
      let raw = arr && arr[idx] !== undefined ? arr[idx] : 0;
      if (!raw) {
        if (idx < nSpans) {
          raw =
            (which === 'lower' ? row.spans[idx].leftColLowerSlope : row.spans[idx].leftColUpperSlope) ||
            0;
        }
        if (!raw && idx > 0) {
          raw =
            (which === 'lower'
              ? row.spans[idx - 1].rightColLowerSlope
              : row.spans[idx - 1].rightColUpperSlope) || 0;
        }
      }
      if (!raw || Math.abs(raw) < 0.015) return 0;
      const colWpx = jointWidthsPx[idx] || defColW * pxPerCmX;
      const maxSafeSlope = Math.min(1.1, (colWpx * 0.85) / Math.max(maxBeamPxH, 1));
      return Math.max(-maxSafeSlope, Math.min(maxSafeSlope, raw));
    };

    const jointLowerSlopesDraw = Array.from({ length: nSpans + 1 }, (_, i) =>
      jointSupports[i] ? resolveJointSlope(i, 'lower') : 0
    );
    const jointUpperSlopesDraw = Array.from({ length: nSpans + 1 }, (_, i) =>
      jointSupports[i] ? resolveJointSlope(i, 'upper') : 0
    );

    const rowLeftContinues = Boolean(row.leftContinues ?? row.spans[0]?.leftContinues);
    const rowRightContinues = Boolean(row.rightContinues ?? row.spans[nSpans - 1]?.rightContinues);
    const leftSlantOverhang = Math.max(
      0,
      -jointLowerSlopesDraw[0] * stubPx,
      -jointUpperSlopesDraw[0] * stubPx,
      -jointLowerSlopesDraw[0] * maxBeamPxH,
      rowLeftContinues ? contStubPx : 0
    );
    const rightSlantOverhang = Math.max(
      0,
      jointLowerSlopesDraw[nSpans] * stubPx,
      jointUpperSlopesDraw[nSpans] * stubPx,
      jointLowerSlopesDraw[nSpans] * maxBeamPxH,
      rowRightContinues ? contStubPx : 0
    );

    // Center symmetrically on x = 700; nudge inward ONLY when the row fits inside the sheet frame
    const totalLeftX = 700 - totalW / 2;
    let adjustedLeftX = totalLeftX;
    const sheetInnerW = 1400 - innerInset * 2 - 44;
    if (totalW + leftSlantOverhang + rightSlantOverhang <= sheetInnerW) {
      if (adjustedLeftX - leftSlantOverhang < innerInset + 22) {
        adjustedLeftX = innerInset + 22 + leftSlantOverhang;
      } else if (adjustedLeftX + totalW + rightSlantOverhang > 1400 - innerInset - 22) {
        adjustedLeftX = Math.max(
          innerInset + 22 + leftSlantOverhang,
          1400 - innerInset - 22 - totalW - rightSlantOverhang
        );
      }
    }

    const maxTopLabelRows = Math.max(
      1,
      ...row.spans.map((s) =>
        Math.max(
          s.zones.left.topLayers[1] > 0 ? 2 : 1,
          s.zones.mid.topLayers[1] > 0 ? 2 : 1,
          s.zones.right.topLayers[1] > 0 ? 2 : 1
        )
      )
    );
    const maxBotLabelRows = Math.max(
      1,
      ...row.spans.map((s) =>
        Math.max(
          s.zones.left.botLayers[1] > 0 ? 2 : 1,
          s.zones.mid.botLayers[1] > 0 ? 2 : 1,
          s.zones.right.botLayers[1] > 0 ? 2 : 1
        )
      )
    );

    const topFlagReach = 12 * annotScale + (maxTopLabelRows - 1) * flagRowStep + flagFsBase * 0.7;
    const topCutDimOffset = (maxTopLabelRows >= 2 ? 42 : 30) * annotScale;
    const topCutDimTop = topCutDimOffset + flagFsBase + 5 * annotScale;
    const isSecondaryMode = beamStyle === 'secondary';
    const upperStubTop = row.isTopStory || isSecondaryMode ? 0 : stubPx + 6 * annotScale;

    const hasAnyAxisLabel = jointAxisLabels.some((lbl) => Boolean(lbl));
    const axisBubbleCenterOffset =
      Math.max(upperStubTop, topCutDimTop, topFlagReach) + axisBubbleR + 10 * annotScale;
    const topReserve = hasAnyAxisLabel
      ? axisBubbleCenterOffset + axisBubbleR + 8 * annotScale
      : Math.max(upperStubTop, topCutDimTop, topFlagReach) + 8 * annotScale;

    const botCutDimOffset = (maxBotLabelRows >= 2 ? 44 : 33) * annotScale;
    const titleOffsetFromBeamBot = Math.max(
      stubPx + 20 * annotScale,
      botCutDimOffset + 24 * annotScale
    );
    const botReserve = titleOffsetFromBeamBot + titleFsBase + 10 * annotScale;

    return {
      row,
      nSpans,
      jointSupports,
      jointWidthsCm,
      jointWidthsPx,
      jointAxisLabels,
      jointLowerSlopesDraw,
      jointUpperSlopesDraw,
      totalW,
      adjustedLeftX,
      maxBeamPxH,
      minBeamPxH,
      stubPx,
      contStubPx,
      axisBubbleCenterOffset,
      topCutDimOffset,
      botCutDimOffset,
      titleOffsetFromBeamBot,
      topReserve,
      botReserve,
      leftOverhang: leftSlantOverhang,
      rightOverhang: rightSlantOverhang,
    };
  });

  const totalStackH =
    preRows.reduce((sum, r) => sum + r.topReserve + r.maxBeamPxH + r.botReserve, 0) +
    Math.max(0, rowCount - 1) * rowGap;

  let cursorY =
    totalStackH <= usableH
      ? usableTop + (usableH - totalStackH) / 2
      : usableTop + 10;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const computedRows: ComputedElevationRowLayout[] = preRows.map((pr) => {
    const beamTopY = Math.round(cursorY + pr.topReserve);
    cursorY += pr.topReserve + pr.maxBeamPxH + pr.botReserve + rowGap;

    const joints: ComputedJointGeom[] = [];
    const spans: ComputedSpanGeom[] = [];
    let cursorX = pr.adjustedLeftX;
    for (let i = 0; i < pr.nSpans; i++) {
      const hasCol = pr.jointSupports[i];
      const jw = pr.jointWidthsPx[i];
      joints.push({
        x: cursorX,
        w: jw,
        wCm: pr.jointWidthsCm[i],
        hasCol,
        label: pr.row.jointLabels[i] ?? null,
        axisLabel: pr.jointAxisLabels[i] ?? null,
        lowerSlope: pr.jointLowerSlopesDraw[i],
        upperSlope: pr.jointUpperSlopesDraw[i],
      });
      cursorX += jw;

      const sp = pr.row.spans[i];
      const spLen = Math.max(sp.lengthCm, 50);
      const spW = spLen * pxPerCmX;
      const hPx = sp.h * pxPerCmY;
      const endCm = computeBeamStirrupEndZoneCm(sp, params, beamStyle);
      const midCm = Math.max(0, sp.lengthCm - endCm * 2);
      // True-scale confinement zone length
      const endPx = Math.min(spW * 0.46, endCm * pxPerCmX);

      spans.push({
        span: sp,
        x: cursorX,
        w: spW,
        hPx,
        endCm,
        midCm,
        endPx,
        isSelected:
          sp.frameId === design.frameId ||
          Boolean(sp.mergedFrameIds?.includes(design.frameId)),
      });
      cursorX += spW;
    }
    joints.push({
      x: cursorX,
      w: pr.jointWidthsPx[pr.nSpans],
      wCm: pr.jointWidthsCm[pr.nSpans],
      hasCol: true,
      label: pr.row.jointLabels[pr.nSpans] ?? null,
      axisLabel: pr.jointAxisLabels[pr.nSpans] ?? null,
      lowerSlope: pr.jointLowerSlopesDraw[pr.nSpans],
      upperSlope: pr.jointUpperSlopesDraw[pr.nSpans],
    });

    const rowMinX = pr.adjustedLeftX - pr.leftOverhang - axisBubbleR;
    const rowMaxX = pr.adjustedLeftX + pr.totalW + pr.rightOverhang + axisBubbleR;
    const rowMinY = beamTopY - pr.topReserve;
    const rowMaxY = beamTopY + pr.maxBeamPxH + pr.botReserve;
    if (rowMinX < minX) minX = rowMinX;
    if (rowMaxX > maxX) maxX = rowMaxX;
    if (rowMinY < minY) minY = rowMinY;
    if (rowMaxY > maxY) maxY = rowMaxY;

    return {
      row: pr.row,
      beamTopY,
      maxBeamPxH: pr.maxBeamPxH,
      minBeamPxH: pr.minBeamPxH,
      stubPx: pr.stubPx,
      contStubPx: pr.contStubPx,
      axisBubbleR,
      axisBubbleCenterOffset: pr.axisBubbleCenterOffset,
      topCutDimOffset: pr.topCutDimOffset,
      botCutDimOffset: pr.botCutDimOffset,
      titleOffsetFromBeamBot: pr.titleOffsetFromBeamBot,
      joints,
      spans,
      totalLeftX: pr.adjustedLeftX,
      totalW: pr.totalW,
    };
  });

  if (!Number.isFinite(minX)) {
    minX = innerInset;
    maxX = 1400 - innerInset;
    minY = innerInset;
    maxY = 850;
  }

  return {
    rows: computedRows,
    pxPerCmX,
    pxPerCmY,
    annotScale,
    drawingBounds: { minX, minY, maxX, maxY },
  };
}

/** Crisp horizontal yellow zigzag break-line matching AutoCAD column cut style */
const CadZigzagBreakH: React.FC<{
  x1: number;
  x2: number;
  y: number;
  stroke: string;
  scale?: number;
}> = ({ x1, x2, y, stroke, scale = 1 }) => {
  const mid = (x1 + x2) / 2;
  const w = Math.max(4, x2 - x1);
  const ext = Math.min(7 * scale, Math.max(2 * scale, w * 0.14));
  const halfZig = Math.min(4.2 * scale, Math.max(1.6 * scale, w * 0.09));
  const z = 4.2 * scale;
  const sw = Math.max(0.14, 0.85 * scale);
  const d = `M ${x1 - ext} ${y} L ${mid - halfZig * 1.5} ${y} L ${mid - halfZig * 0.6} ${y - z} L ${mid + halfZig * 0.6} ${y + z} L ${mid + halfZig * 1.5} ${y} L ${x2 + ext} ${y}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth={sw} strokeLinejoin="miter" />;
};

/** Crisp vertical magenta zigzag break-line matching AutoCAD continuing beam cut style */
const CadZigzagBreakV: React.FC<{
  x: number;
  y1: number;
  y2: number;
  stroke: string;
  scale?: number;
}> = ({ x, y1, y2, stroke, scale = 1 }) => {
  const mid = (y1 + y2) / 2;
  const h = Math.max(6, y2 - y1);
  const ext = Math.min(6 * scale, Math.max(2 * scale, h * 0.12));
  const halfZig = Math.min(4.0 * scale, Math.max(1.5 * scale, h * 0.085));
  const z = 4.0 * scale;
  const sw = Math.max(0.14, 0.85 * scale);
  const d = `M ${x} ${y1 - ext} L ${x} ${mid - halfZig * 1.5} L ${x - z} ${mid - halfZig * 0.6} L ${x + z} ${mid + halfZig * 0.6} L ${x} ${mid + halfZig * 1.5} L ${x} ${y2 + ext}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth={sw} strokeLinejoin="miter" />;
};

/** Green vertical leader stem with dot(s) on red bars and metric bar flags (right- or left-pointing) */
const RebarLeaderFlag: React.FC<{
  x: number;
  barYs: number[];
  labels: string[];
  direction: 'up' | 'down';
  beamEdgeY: number;
  color: string;
  fontSize: number;
  annotScale?: number;
  align?: 'right' | 'left';
}> = ({ x, barYs, labels, direction, beamEdgeY, color, fontSize, annotScale = 1, align = 'right' }) => {
  if (labels.length === 0) return null;
  const tickLen = Math.max(3.5, fontSize * 0.85);
  const rowStep = fontSize + 2.5 * annotScale;
  const sign = align === 'left' ? -1 : 1;
  const tickYs =
    direction === 'up'
      ? labels.map((_, i) => beamEdgeY - 12 * annotScale - (labels.length - 1 - i) * rowStep)
      : labels.map((_, i) => beamEdgeY + 14 * annotScale + i * rowStep);

  const startBarY =
    direction === 'up'
      ? Math.max(...barYs)
      : Math.min(...barYs);
  const endStemY =
    direction === 'up'
      ? Math.min(...tickYs)
      : Math.max(...tickYs);

  const sw = Math.max(0.12, 0.72 * annotScale);
  const dotR = Math.max(0.35, 1.35 * annotScale);

  return (
    <g>
      {/* Vertical green leader stem */}
      <line x1={x} y1={startBarY} x2={x} y2={endStemY} stroke={color} strokeWidth={sw} />
      {/* Filled green dot(s) directly on red rebar line(s) */}
      {barYs.map((by, idx) => (
        <circle key={`dot-${idx}`} cx={x} cy={by} r={dotR} fill={color} stroke="none" />
      ))}
      {/* Horizontal tick + green metric text per physical layer */}
      {labels.map((lbl, idx) => {
        const ty = tickYs[idx];
        return (
          <g key={`lbl-${idx}`}>
            <line x1={x} y1={ty} x2={x + sign * tickLen} y2={ty} stroke={color} strokeWidth={sw} />
            <text
              x={x + sign * (tickLen + 2 * annotScale)}
              y={ty + fontSize * 0.34}
              textAnchor={align === 'left' ? 'end' : 'start'}
              fill={color}
              fontSize={fontSize}
              fontWeight="500"
              fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
            >
              {lbl}
            </text>
          </g>
        );
      })}
    </g>
  );
};

const Rc05BeamContent: React.FC<{
  design: BeamRebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointAxisLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
  storyOrder?: string[];
  sectionPage: BeamSectionSheetPage | null;
  totalBeamCount: number;
  sectionScopeLabel?: string;
  innerInset: number;
  params: ConcreteDesignParams;
  beamStyle: Rc05BeamStyle;
  beamViewMode: Rc05BeamViewMode;
  theme: Rc05ColorTheme;
  pal: Palette;
  layers: Rc05LayerVisibility;
  pxPerCm: number;
  drawingScale: Rc05DrawingScale;
  scaleLabel: string;
}> = ({
  design,
  continuousSpans,
  continuousJointSupports,
  continuousJointLabels,
  continuousJointAxisLabels,
  continuousJointWidthsCm,
  stackedElevationRows,
  storyOrder,
  sectionPage,
  totalBeamCount,
  sectionScopeLabel,
  innerInset,
  params,
  beamStyle,
  beamViewMode,
  theme,
  pal,
  layers,
  pxPerCm,
  drawingScale: _drawingScale,
  scaleLabel,
}) => {
  void _drawingScale;
  const spans =
    continuousSpans && continuousSpans.length >= 2 ? continuousSpans : [design];
  void spans;

  // === DEDICATED FULL-WIDTH CONSOLIDATED BEAM CROSS-SECTIONS SHEET (所有梁起點/中點/終點橫斷面，依比例真實繪製) ===
  if (beamViewMode === 'sections' && sectionPage) {
    const elevColors = BEAM_ELEV_COLORS[theme];
    const tableRuleColor = theme === 'cadDark' ? '#ffffff' : '#334155';
    const [colLeftX, colMidX, colRightX] = sectionPage.colXs;
    const [leftEdge, idColDividerX, col12DividerX, col23DividerX, rightEdge] =
      sectionPage.tableColBounds;
    const { headerTopY, headerBottomY, rows, pageIndex, totalPages, beamRangeLabel } = sectionPage;
    const lastRow = rows[rows.length - 1];
    const tableBotY = lastRow ? lastRow.rowTopRuleY + lastRow.rowHeight : Math.max(headerBottomY + 80, 816);
    const headerMidY = (headerTopY + headerBottomY) / 2;
    const secAnnotScale = Math.max(0.32, Math.min(2.2, pxPerCm / 0.8323));
    const swTable = Math.max(0.24, Math.min(1.05, 0.55 * pxPerCm));
    const headerFs = Math.max(9.5, Math.min(14, 12.5 * Math.max(0.76, Math.min(1.12, secAnnotScale))));
    const subHeaderFs = Math.max(7.8, Math.min(11, 9.8 * Math.max(0.78, Math.min(1.12, secAnnotScale))));

    return (
      <g key={`sec-sheet-${pxPerCm.toFixed(4)}-${pageIndex}`}>
        {/* Crisp White Table Outer Frame & Column Dividers (matching MIDAS DShop schedule look) */}
        {layers.border && (
          <g fill="none" stroke={tableRuleColor}>
            <rect
              x={leftEdge}
              y={headerTopY}
              width={rightEdge - leftEdge}
              height={tableBotY - headerTopY}
              strokeWidth={swTable}
            />
            <line x1={leftEdge} y1={headerBottomY} x2={rightEdge} y2={headerBottomY} strokeWidth={swTable} />
            <line x1={idColDividerX} y1={headerTopY} x2={idColDividerX} y2={tableBotY} strokeWidth={swTable * 0.85} />
            <line x1={col12DividerX} y1={headerTopY} x2={col12DividerX} y2={tableBotY} strokeWidth={swTable * 0.7} strokeOpacity="0.6" />
            <line x1={col23DividerX} y1={headerTopY} x2={col23DividerX} y2={tableBotY} strokeWidth={swTable * 0.7} strokeOpacity="0.6" />
          </g>
        )}

        {layers.text && (
          <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif" textAnchor="middle">
            <text x={(leftEdge + idColDividerX) / 2} y={headerMidY - 2} fill={elevColors.col} fontSize={headerFs} fontWeight="700">
              梁編號分類
            </text>
            <text x={(leftEdge + idColDividerX) / 2} y={headerMidY + subHeaderFs + 2} fill={elevColors.title} fontSize={subHeaderFs} fontFamily="JetBrains Mono, monospace">
              樓層 · 斷面 b×h
            </text>

            <text x={(idColDividerX + col12DividerX) / 2} y={headerMidY - 2} fill={elevColors.title} fontSize={headerFs} fontWeight="700">
              起點斷面（左端 I）
            </text>
            <text x={(idColDividerX + col12DividerX) / 2} y={headerMidY + subHeaderFs + 2} fill={elevColors.stirrup} fontSize={subHeaderFs}>
              支承端部配筋 · {scaleLabel}
            </text>

            <text x={(col12DividerX + col23DividerX) / 2} y={headerMidY - 2} fill={elevColors.col} fontSize={headerFs} fontWeight="700">
              中點斷面（跨中 M）
            </text>
            <text x={(col12DividerX + col23DividerX) / 2} y={headerMidY + subHeaderFs + 2} fill={elevColors.stirrup} fontSize={subHeaderFs}>
              跨中正彎矩配筋 · {scaleLabel}
            </text>

            <text x={(col23DividerX + rightEdge) / 2} y={headerMidY - 2} fill={elevColors.title} fontSize={headerFs} fontWeight="700">
              終點斷面（右端 J）
            </text>
            <text x={(col23DividerX + rightEdge) / 2} y={headerMidY + subHeaderFs + 2} fill={elevColors.stirrup} fontSize={subHeaderFs}>
              支承端部配筋 · {scaleLabel}
            </text>
          </g>
        )}

        {/* Paginated Beam Rows Classified by Beam ID — Start (起點 I) / Mid (中點 M) / End (終點 J) */}
        {rows.map((row, rowIdx) => {
          const { beam: sp, topY: rowY, rowTopRuleY, rowHeight, effectivePxPerCm } = row;
          const isSel = sp.frameId === design.frameId;
          const labelMidY = rowTopRuleY + rowHeight * 0.44;
          const idFs = Math.max(9, Math.min(15.5, 13.5 * Math.max(0.7, Math.min(1.15, secAnnotScale))));
          const idSubFs = Math.max(7.5, Math.min(11.5, 10.2 * Math.max(0.74, Math.min(1.12, secAnnotScale))));
          const stMetric = sp.stirrupBar.metricName;
          const sLeft = sp.stirrupSpacingLeftCm ?? sp.stirrupSpacingEndCm;
          const sMid = sp.stirrupSpacingMidCm;
          const sRight = sp.stirrupSpacingRightCm ?? sp.stirrupSpacingEndCm;
          const legsLeft = sp.stirrupLegsLeft ?? sp.stirrupLegs;
          const legsMid = sp.stirrupLegsMid ?? 2;
          const legsRight = sp.stirrupLegsRight ?? sp.stirrupLegs;
          const midConfined = 2 * sp.h >= sp.lengthCm / 2;

          return (
            <g key={sp.frameId}>
              {/* Crisp white horizontal top rule directly above each row's beam cross-sections (matching screenshot) */}
              {rowIdx > 0 && layers.border && (
                <line
                  x1={leftEdge}
                  y1={rowTopRuleY}
                  x2={rightEdge}
                  y2={rowTopRuleY}
                  stroke={tableRuleColor}
                  strokeWidth={swTable * 0.95}
                />
              )}

              {/* Left Beam ID Classification Cell */}
              {layers.text && (
                <g fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace">
                  {isSel && (
                    <rect
                      x={leftEdge + 3}
                      y={rowTopRuleY + 3}
                      width={idColDividerX - leftEdge - 6}
                      height={Math.max(24, rowHeight - 6)}
                      rx="2"
                      fill={elevColors.title}
                      fillOpacity="0.08"
                      stroke={elevColors.title}
                      strokeWidth="0.9"
                      strokeOpacity="0.7"
                    />
                  )}
                  <text
                    x={leftEdge + 12}
                    y={labelMidY - idSubFs * 0.9}
                    fill={isSel ? elevColors.title : elevColors.col}
                    fontSize={idFs}
                    fontWeight="700"
                  >
                    {isSel
                      ? `▶ ${stripStoryPrefixFromLabel(sp.story, sp.label)}`
                      : stripStoryPrefixFromLabel(sp.story, sp.label)}
                  </text>
                  <text
                    x={leftEdge + 12}
                    y={labelMidY + idSubFs * 0.55}
                    fill={elevColors.title}
                    fontSize={idSubFs}
                    fontWeight="600"
                  >
                    {sp.story} · {sp.b}×{sp.h}
                  </text>
                  <text
                    x={leftEdge + 12}
                    y={labelMidY + idSubFs * 1.95}
                    fill={elevColors.stirrup}
                    fontSize={idSubFs * 0.94}
                  >
                    L={sp.lengthCm} cm
                  </text>
                  <text
                    x={leftEdge + 12}
                    y={labelMidY + idSubFs * 3.25}
                    fill={elevColors.stirrup}
                    fontSize={idSubFs * 0.88}
                  >
                    {stMetric}@{sLeft}/{sMid}/{sRight}
                  </text>
                </g>
              )}

              {/* Column 1: Start Section (起點 左端 I — 2h 圍束區) */}
              <Rc05BeamSectionDetail
                cx={colLeftX}
                topY={rowY}
                b={sp.b}
                h={sp.h}
                cover={params.cover}
                stirrupDb={sp.stirrupBar.db}
                stirrupLegs={legsLeft}
                inConfinementZone={true}
                zone={sp.zones.left}
                positionTag="起點 (I)"
                pxPerCm={effectivePxPerCm}
                stirrupNote={legsLeft >= 3 ? `${stMetric}@${sLeft} (${legsLeft}肢)` : `${stMetric}@${sLeft}`}
                elevColors={elevColors}
                layers={layers}
              />

              {/* Column 2: Midspan Section (中點 跨中 M) */}
              <Rc05BeamSectionDetail
                cx={colMidX}
                topY={rowY}
                b={sp.b}
                h={sp.h}
                cover={params.cover}
                stirrupDb={sp.stirrupBar.db}
                stirrupLegs={legsMid}
                inConfinementZone={midConfined}
                zone={sp.zones.mid}
                positionTag="中點 (M)"
                pxPerCm={effectivePxPerCm}
                stirrupNote={legsMid >= 3 ? `${stMetric}@${sMid} (${legsMid}肢)` : `${stMetric}@${sMid}`}
                elevColors={elevColors}
                layers={layers}
              />

              {/* Column 3: End Section (終點 右端 J — 2h 圍束區) */}
              <Rc05BeamSectionDetail
                cx={colRightX}
                topY={rowY}
                b={sp.b}
                h={sp.h}
                cover={params.cover}
                stirrupDb={sp.stirrupBar.db}
                stirrupLegs={legsRight}
                inConfinementZone={true}
                zone={sp.zones.right}
                positionTag="終點 (J)"
                pxPerCm={effectivePxPerCm}
                stirrupNote={legsRight >= 3 ? `${stMetric}@${sRight} (${legsRight}肢)` : `${stMetric}@${sRight}`}
                elevColors={elevColors}
                layers={layers}
              />
            </g>
          );
        })}

        {/* Sheet Footer Subtitle */}
        {layers.text && (
          <text
            x={(leftEdge + rightEdge) / 2}
            y={Math.max(839, tableBotY + 20)}
            textAnchor="middle"
            fill={elevColors.title}
            fontSize="13.5"
            fontWeight="700"
            fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif"
          >
            梁配筋橫斷面圖集（{sectionScopeLabel || '全部樓層'} · {beamRangeLabel} · 共 {totalBeamCount} 支梁 · 第 {pageIndex + 1} / {totalPages} 張 · {scaleLabel}）
          </text>
        )}
      </g>
    );
  }

  // === DEDICATED FULL-WIDTH TAIWAN CAD BEAM LONGITUDINAL ELEVATION SHEET (TRUE ISOTROPIC SCALE) ===
  // Matches authentic AutoCAD continuous RC beam elevation style at exact 1:drawingScale:
  // Pure black background, Yellow columns with zigzag break lines (top story flush),
  // Cyan column grid-axis bubbles (X1..Xn / Y1..Ym), Magenta beam concrete outlines,
  // Red longitudinal bars with nested 90° hooks, Green 3-zone stirrup dividers + inline callouts + bar flags,
  // Cyan underlined "{story} {label} ({b}x{h})" span titles.
  const elevColors = BEAM_ELEV_COLORS[theme];
  const resolvedRows =
    stackedElevationRows && stackedElevationRows.length > 0
      ? stackedElevationRows
      : buildFallbackElevationRows(
          design,
          continuousSpans,
          continuousJointSupports,
          continuousJointLabels,
          continuousJointAxisLabels,
          continuousJointWidthsCm,
          storyOrder
        );

  const layout = computeBeamElevationLayout(
    design,
    resolvedRows,
    innerInset,
    pxPerCm,
    params,
    beamStyle
  );
  const { annotScale } = layout;
  const swScale = Math.max(0.14, Math.min(1.8, (pxPerCm / 0.8323) * 0.72));
  const isSecondaryBeam = beamStyle === 'secondary';

  return (
    <g>
      {layout.rows.map((rowLayout, rIdx) => {
        const {
          row,
          beamTopY,
          maxBeamPxH,
          minBeamPxH,
          stubPx,
          contStubPx,
          axisBubbleR,
          axisBubbleCenterOffset,
          topCutDimOffset,
          botCutDimOffset,
          titleOffsetFromBeamBot,
          joints,
          spans: spanGeom,
        } = rowLayout;
        const nSpans = spanGeom.length;
        const leftCol = joints[0];
        const rightCol = joints[nSpans];
        const rowLeftContinues = Boolean(row.leftContinues ?? row.spans[0]?.leftContinues);
        const rowRightContinues = Boolean(row.rightContinues ?? row.spans[nSpans - 1]?.rightContinues);
        const leftContX = leftCol.x - contStubPx;
        const rightContX = rightCol.x + rightCol.w + contStubPx;

        // Vertical rebar tracks inside beam depth (true-scale cover & layer gap)
        const barCoverPx = Math.min(minBeamPxH * 0.16, Math.max(1.2, (params.cover + 1.5) * pxPerCm));
        const layerGapPx = Math.min(minBeamPxH * 0.12, Math.max(1.0, 4.5 * pxPerCm));
        const yTop1 = beamTopY + barCoverPx;
        const yTop2 = yTop1 + layerGapPx;
        const yBot1Base = beamTopY + minBeamPxH - barCoverPx;
        const yBot2Base = yBot1Base - layerGapPx;

        // Slanted column geometry helper per joint (reduces identically to vertical when slope === 0)
        const getJointColGeom = (ci: number) => {
          const jg = joints[ci];
          const leftH = ci > 0 ? spanGeom[ci - 1].hPx : spanGeom[0].hPx;
          const rightH = ci < nSpans ? spanGeom[ci].hPx : spanGeom[nSpans - 1].hPx;
          const jointH = Math.max(leftH, rightH);
          const jointBotY = beamTopY + jointH;
          const upperY = beamTopY - stubPx;
          const lowerY = jointBotY + stubPx;
          const sLo = jg.lowerSlope || 0;
          const sUp = jg.upperSlope || 0;
          const botL = jg.x;
          const botR = jg.x + jg.w;
          const topL = botL - jointH * sLo;
          const topR = botR - jointH * sLo;
          const loStubL = botL + stubPx * sLo;
          const loStubR = botR + stubPx * sLo;
          const upStubL = topL + stubPx * sUp;
          const upStubR = topR + stubPx * sUp;
          return { jointH, jointBotY, upperY, lowerY, sLo, sUp, botL, botR, topL, topR, loStubL, loStubR, upStubL, upStubR };
        };
        const leftColGeom = getJointColGeom(0);
        const rightColGeom = getJointColGeom(nSpans);
        const sLeft = isSecondaryBeam ? 0 : leftColGeom.sLo;
        const sRight = isSecondaryBeam ? 0 : rightColGeom.sLo;
        const lenLeft = Math.hypot(sLeft, 1);
        const lenRight = Math.hypot(sRight, 1);
        const colLeftOuterX = (y: number) => leftColGeom.botL + (y - leftColGeom.jointBotY) * sLeft;
        const colRightOuterX = (y: number) => rightColGeom.botR + (y - rightColGeom.jointBotY) * sRight;

        // Exterior hook positions & slanted anchorage helpers (true scale, parallel to slanted column outer face)
        // Stagger top & bottom 90° hooks horizontally so they never align in a single vertical line.
        const hookInsetL = Math.max(1.5, Math.min(leftCol.w * 0.16, 7.5 * pxPerCm));
        const hookInsetR = Math.max(1.5, Math.min(rightCol.w * 0.16, 7.5 * pxPerCm));
        const staggerL = Math.max(1.2, Math.min(leftCol.w * 0.08, 3.2 * pxPerCm));
        const staggerR = Math.max(1.2, Math.min(rightCol.w * 0.08, 3.2 * pxPerCm));
        const layerStepL = Math.max(1.8, Math.min(leftCol.w * 0.13, 5.5 * pxPerCm));
        const layerStepR = Math.max(1.8, Math.min(rightCol.w * 0.13, 5.5 * pxPerCm));
        const topInsetL1 = Math.abs(sLeft) > 0.01 ? hookInsetL + 3.2 * pxPerCm : hookInsetL;
        const topInsetL2 = topInsetL1 + layerStepL;
        const botInsetL1 = topInsetL1 + staggerL;
        const botInsetL2 = botInsetL1 + layerStepL;
        const topInsetR1 = Math.abs(sRight) > 0.01 ? hookInsetR + 3.2 * pxPerCm : hookInsetR;
        const topInsetR2 = topInsetR1 + layerStepR;
        const botInsetR1 = topInsetR1 + staggerR;
        const botInsetR2 = botInsetR1 + layerStepR;

        const hookDrop1 = Math.min(minBeamPxH * 0.48, 25 * pxPerCm);
        const hookDrop2 = Math.max(minBeamPxH * 0.24, hookDrop1 - 4.0 * pxPerCm);
        const botHookRise1 = Math.min(minBeamPxH * 0.46, 23 * pxPerCm);
        const botHookRise2 = Math.max(minBeamPxH * 0.22, botHookRise1 - 4.0 * pxPerCm);
        const hookBendR1 = Math.max(0.9, Math.min(3.2 * annotScale, minBeamPxH * 0.08));
        const hookBendR2 = Math.max(0.75, hookBendR1 * 0.82);

        const buildLeftTopHookStart = (yBar: number, inset: number, dropY: number, r = hookBendR1): string => {
          const rr = Math.min(r, hookBendR1);
          const cx = colLeftOuterX(yBar) + inset * lenLeft;
          const tx = cx + dropY * sLeft;
          const ty = yBar + dropY;
          const p1x = cx + (rr * sLeft) / lenLeft;
          const p1y = yBar + rr / lenLeft;
          return `M ${tx} ${ty} L ${p1x} ${p1y} Q ${cx} ${yBar} ${cx + rr} ${yBar}`;
        };
        const buildRightTopHookEnd = (yBar: number, inset: number, dropY: number, r = hookBendR1): string => {
          const rr = Math.min(r, hookBendR1);
          const cx = colRightOuterX(yBar) - inset * lenRight;
          const tx = cx + dropY * sRight;
          const ty = yBar + dropY;
          const p2x = cx + (rr * sRight) / lenRight;
          const p2y = yBar + rr / lenRight;
          return `L ${cx - rr} ${yBar} Q ${cx} ${yBar} ${p2x} ${p2y} L ${tx} ${ty}`;
        };
        const buildLeftBotHookStart = (yBar: number, inset: number, riseY: number, r = hookBendR1): string => {
          const cx = colLeftOuterX(yBar) + inset * lenLeft;
          const rr = Math.min(r, hookBendR1);
          const tx = cx - riseY * sLeft;
          const ty = yBar - riseY;
          const p1x = cx - (rr * sLeft) / lenLeft;
          const p1y = yBar - rr / lenLeft;
          return `M ${tx} ${ty} L ${p1x} ${p1y} Q ${cx} ${yBar} ${cx + rr} ${yBar}`;
        };
        const buildRightBotHookEnd = (yBar: number, inset: number, riseY: number, r = hookBendR1): string => {
          const cx = colRightOuterX(yBar) - inset * lenRight;
          const rr = Math.min(r, hookBendR1);
          const tx = cx - riseY * sRight;
          const ty = yBar - riseY;
          const p2x = cx - (rr * sRight) / lenRight;
          const p2y = yBar - rr / lenRight;
          return `L ${cx - rr} ${yBar} Q ${cx} ${yBar} ${p2x} ${p2y} L ${tx} ${ty}`;
        };

        // Compute MIDAS Gen / DShop + RC05 cutoff plan per span at EXACT true scale (cm * pxPerCm)
        const cutoffPlans = computeGirderCutoffPlan(
          row.spans,
          joints.map((j) => j.hasCol),
          params,
          { leftContinues: rowLeftContinues, rightContinues: rowRightContinues },
          beamStyle
        );
        const spanCutoffs = spanGeom.map((g, si) => {
          const plan = cutoffPlans[si];
          const topLeftCutPx = Math.min(g.w * 0.46, plan.topLeftCutCm * pxPerCm);
          const topRightCutPx = Math.min(g.w * 0.46, plan.topRightCutCm * pxPerCm);
          const botMidLeftCutPx = Math.min(g.w * 0.46, plan.botMidLeftCutFromColCm * pxPerCm);
          const botMidRightCutPx = Math.min(g.w * 0.46, plan.botMidRightCutFromColCm * pxPerCm);
          const botEndLeftCutPx = Math.min(g.w * 0.46, plan.botEndLeftCutCm * pxPerCm);
          const botEndRightCutPx = Math.min(g.w * 0.46, plan.botEndRightCutCm * pxPerCm);
          return {
            plan,
            topLeftCutPx,
            topRightCutPx,
            botMidLeftCutPx,
            botMidRightCutPx,
            botEndLeftCutPx,
            botEndRightCutPx,
          };
        });

        // Physical continuous 2nd layer exists everywhere only if ALL zones physically have layers[1] > 0
        const allTopL2 = cutoffPlans.every(
          (p) => p.leftHasTopL2 && p.midHasTopLayer2 && p.rightHasTopL2
        );
        const allBotL2 = cutoffPlans.every(
          (p) => p.leftHasBotL2 && p.midHasBotLayer2 && p.rightHasBotL2
        );

        // Smooth curved cutoff hook branching off Layer 1 (matches MIDAS DShop curved hooks)
        const renderCurvedHook = (
          xCut: number,
          yBar: number,
          dirX: 1 | -1,
          dirY: 1 | -1,
          key: string
        ) => {
          const dx = Math.max(3.0, 11 * pxPerCm);
          const dy = Math.max(1.5, 5.2 * pxPerCm);
          return (
            <path
              key={key}
              strokeWidth={1.25 * swScale}
              d={`M ${xCut} ${yBar} Q ${xCut + dirX * dx * 0.55} ${yBar} ${xCut + dirX * dx} ${yBar + dirY * dy}`}
            />
          );
        };

        const anyBottomCutDim = spanCutoffs.some(
          (c) =>
            c.plan.hasLeftBotMidCut ||
            c.plan.hasRightBotMidCut ||
            c.plan.hasLeftBotEndCut ||
            c.plan.hasRightBotEndCut
        );

        return (
          <g key={`elev-row-${row.story}-${rIdx}`}>
            {/* === 0. COLUMN STRUCTURAL GRID AXIS BUBBLES (X1..Xn or Y1..Ym) + VERTICAL DASH-DOT CENTERLINES === */}
            {(layers.symbol || layers.text) && (
              <g>
                {joints.map((jg, ci) => {
                  if (!jg.hasCol || !jg.axisLabel) return null;
                  const cg = getJointColGeom(ci);
                  const hasUpperStub = !row.isTopStory && !isSecondaryBeam;
                  const axisCx = hasUpperStub
                    ? (cg.upStubL + cg.upStubR) / 2
                    : (cg.topL + cg.topR) / 2;
                  const bubbleCy = beamTopY - axisBubbleCenterOffset;
                  const lineBotY = hasUpperStub ? cg.upperY : beamTopY;
                  const isCompound = jg.axisLabel.includes('/') || jg.axisLabel.length > 3;
                  const bubbleFs = Math.max(
                    4.4,
                    Math.min(16, (isCompound ? 9.2 : 11.0) * annotScale)
                  );
                  const pillW = isCompound
                    ? Math.max(axisBubbleR * 2.3, jg.axisLabel.length * bubbleFs * 0.65 + 7 * annotScale)
                    : axisBubbleR * 2;
                  const dashStr = `${(5.5 * annotScale).toFixed(1)} ${(2.8 * annotScale).toFixed(1)} ${(1.4 * annotScale).toFixed(1)} ${(2.8 * annotScale).toFixed(1)}`;
                  return (
                    <g key={`axis-${rIdx}-${ci}`}>
                      {/* Vertical dash-dot grid centerline from axis bubble down to column top */}
                      <line
                        x1={axisCx}
                        y1={bubbleCy + axisBubbleR}
                        x2={axisCx}
                        y2={lineBotY}
                        stroke={elevColors.title}
                        strokeOpacity={0.55}
                        strokeWidth={0.85 * swScale}
                        strokeDasharray={dashStr}
                      />
                      {/* Axis Circle / Pill Bubble */}
                      {isCompound ? (
                        <rect
                          x={axisCx - pillW / 2}
                          y={bubbleCy - axisBubbleR}
                          width={pillW}
                          height={axisBubbleR * 2}
                          rx={axisBubbleR}
                          fill={elevColors.bg}
                          stroke={elevColors.title}
                          strokeWidth={1.25 * swScale}
                        />
                      ) : (
                        <circle
                          cx={axisCx}
                          cy={bubbleCy}
                          r={axisBubbleR}
                          fill={elevColors.bg}
                          stroke={elevColors.title}
                          strokeWidth={1.25 * swScale}
                        />
                      )}
                      {/* Axis ID Text (e.g. X1, X2, Y1, Y1/Y5) */}
                      <text
                        x={axisCx}
                        y={bubbleCy + bubbleFs * 0.36}
                        textAnchor="middle"
                        fill={elevColors.title}
                        fontSize={bubbleFs}
                        fontWeight="700"
                        fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace"
                      >
                        {jg.axisLabel}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* === 1. YELLOW COLUMNS (大梁) OR HANGING FLAT-BOTTOM SUPPORTING GIRDERS (小梁) === */}
            {layers.conc && (
              <g stroke={elevColors.col} fill="none" strokeWidth={1.25 * swScale}>
                {joints.map((jg, ci) => {
                  if (!jg.hasCol) return null;
                  const isFirst = ci === 0;
                  const isLast = ci === nSpans;
                  const cg = getJointColGeom(ci);

                  if (isSecondaryBeam) {
                    // Secondary beam (小梁): flush top with hanging rectangular supporting girder below (flat closed bottom, no zigzag)
                    const girderBotY = cg.jointBotY + Math.max(8 * pxPerCm, stubPx * 0.65);
                    return (
                      <g key={`col-${rIdx}-${ci}`}>
                        <line x1={cg.botL} y1={cg.jointBotY} x2={cg.botL} y2={girderBotY} />
                        <line x1={cg.botR} y1={cg.jointBotY} x2={cg.botR} y2={girderBotY} />
                        <line x1={cg.botL} y1={girderBotY} x2={cg.botR} y2={girderBotY} />
                        {isFirst && !rowLeftContinues && (
                          <line x1={cg.botL} y1={beamTopY} x2={cg.botL} y2={cg.jointBotY} />
                        )}
                        {isLast && !rowRightContinues && (
                          <line x1={cg.botR} y1={beamTopY} x2={cg.botR} y2={cg.jointBotY} />
                        )}
                        {ci > 0 && spanGeom[ci - 1].hPx < cg.jointH - 0.5 && (
                          <line x1={cg.botL} y1={beamTopY + spanGeom[ci - 1].hPx} x2={cg.botL} y2={cg.jointBotY} />
                        )}
                        {ci < nSpans && spanGeom[ci].hPx < cg.jointH - 0.5 && (
                          <line x1={cg.botR} y1={beamTopY + spanGeom[ci].hPx} x2={cg.botR} y2={cg.jointBotY} />
                        )}
                      </g>
                    );
                  }

                  return (
                    <g key={`col-${rIdx}-${ci}`}>
                      {/* Upper column stub (omitted on Roof / top story; slanted when upper column leans) */}
                      {!row.isTopStory && (
                        <>
                          <line x1={cg.upStubL} y1={cg.upperY} x2={cg.topL} y2={beamTopY} />
                          <line x1={cg.upStubR} y1={cg.upperY} x2={cg.topR} y2={beamTopY} />
                          <CadZigzagBreakH x1={cg.upStubL} x2={cg.upStubR} y={cg.upperY} stroke={elevColors.col} scale={annotScale} />
                        </>
                      )}

                      {/* Lower column stub (always present below beam soffit; slanted when lower column leans) */}
                      <line x1={cg.botL} y1={cg.jointBotY} x2={cg.loStubL} y2={cg.lowerY} />
                      <line x1={cg.botR} y1={cg.jointBotY} x2={cg.loStubR} y2={cg.lowerY} />
                      <CadZigzagBreakH x1={cg.loStubL} x2={cg.loStubR} y={cg.lowerY} stroke={elevColors.col} scale={annotScale} />

                      {/* Continuous outer column face ONLY on true exterior (non-continuing) end columns */}
                      {isFirst && !rowLeftContinues && (
                        <line x1={cg.topL} y1={beamTopY} x2={cg.botL} y2={cg.jointBotY} />
                      )}
                      {isLast && !rowRightContinues && (
                        <line x1={cg.topR} y1={beamTopY} x2={cg.botR} y2={cg.jointBotY} />
                      )}
                      {/* Close stepped interior column face when adjacent span soffits have different depths */}
                      {ci > 0 && spanGeom[ci - 1].hPx < cg.jointH - 0.5 && (
                        <line x1={cg.botL} y1={beamTopY + spanGeom[ci - 1].hPx} x2={cg.botL} y2={cg.jointBotY} />
                      )}
                      {ci < nSpans && spanGeom[ci].hPx < cg.jointH - 0.5 && (
                        <line x1={cg.botR} y1={beamTopY + spanGeom[ci].hPx} x2={cg.botR} y2={cg.jointBotY} />
                      )}
                    </g>
                  );
                })}
              </g>
            )}

            {/* === 2. MAGENTA BEAM TOP & BOTTOM CONCRETE OUTLINES + CONTINUING BREAK LINES === */}
            {layers.conc && (
              <g stroke={elevColors.beam} fill="none" strokeWidth={1.3 * swScale}>
                {/* Roof top edge & secondary-beam top edge run unbroken across all supports */}
                {row.isTopStory || isSecondaryBeam ? (
                  <line
                    x1={rowLeftContinues ? leftContX : isSecondaryBeam ? leftColGeom.botL : leftColGeom.topL}
                    y1={beamTopY}
                    x2={rowRightContinues ? rightContX : isSecondaryBeam ? rightColGeom.botR : rightColGeom.topR}
                    y2={beamTopY}
                  />
                ) : (
                  <>
                    {spanGeom.map((g, si) => {
                      const leftTopX = joints[si].hasCol ? getJointColGeom(si).topR : g.x;
                      const rightTopX = joints[si + 1].hasCol ? getJointColGeom(si + 1).topL : g.x + g.w;
                      return (
                        <line
                          key={`bt-${rIdx}-${si}`}
                          x1={leftTopX}
                          y1={beamTopY}
                          x2={rightTopX}
                          y2={beamTopY}
                        />
                      );
                    })}
                    {rowLeftContinues && (
                      <line x1={leftContX} y1={beamTopY} x2={leftColGeom.topL} y2={beamTopY} />
                    )}
                    {rowRightContinues && (
                      <line
                        x1={rightColGeom.topR}
                        y1={beamTopY}
                        x2={rightContX}
                        y2={beamTopY}
                      />
                    )}
                  </>
                )}

                {/* Continuing beam soffit stubs + magenta vertical zigzag break lines at interior continuing supports */}
                {rowLeftContinues && (
                  <g>
                    <line
                      x1={leftContX}
                      y1={beamTopY + spanGeom[0].hPx}
                      x2={leftColGeom.botL}
                      y2={beamTopY + spanGeom[0].hPx}
                    />
                    <CadZigzagBreakV
                      x={leftContX}
                      y1={beamTopY}
                      y2={beamTopY + spanGeom[0].hPx}
                      stroke={elevColors.beam}
                      scale={annotScale}
                    />
                  </g>
                )}
                {rowRightContinues && (
                  <g>
                    <line
                      x1={rightColGeom.botR}
                      y1={beamTopY + spanGeom[nSpans - 1].hPx}
                      x2={rightContX}
                      y2={beamTopY + spanGeom[nSpans - 1].hPx}
                    />
                    <CadZigzagBreakV
                      x={rightContX}
                      y1={beamTopY}
                      y2={beamTopY + spanGeom[nSpans - 1].hPx}
                      stroke={elevColors.beam}
                      scale={annotScale}
                    />
                  </g>
                )}

                {/* Beam soffit lines between column faces */}
                {spanGeom.map((g, si) => (
                  <g key={`bb-${rIdx}-${si}`}>
                    <line
                      x1={g.x}
                      y1={beamTopY + g.hPx}
                      x2={g.x + g.w}
                      y2={beamTopY + g.hPx}
                    />
                    {si < nSpans - 1 && !joints[si + 1].hasCol && (
                      <>
                        {!row.isTopStory && (
                          <line
                            x1={g.x + g.w}
                            y1={beamTopY}
                            x2={spanGeom[si + 1].x}
                            y2={beamTopY}
                          />
                        )}
                        {Math.abs(spanGeom[si + 1].hPx - g.hPx) > 0.5 && (
                          <line
                            x1={g.x + g.w}
                            y1={beamTopY + g.hPx}
                            x2={g.x + g.w}
                            y2={beamTopY + spanGeom[si + 1].hPx}
                          />
                        )}
                      </>
                    )}
                  </g>
                ))}
              </g>
            )}

            {/* === 3. RED LONGITUDINAL MAIN BARS + SLANTED/90° HOOKS + CURVED CUTOFF HOOKS + PHYSICAL LAYER-2 BARS === */}
            {layers.rebar && (
              <g stroke={elevColors.rebar} fill="none" strokeLinecap="round" strokeLinejoin="round">
                {/* Top Layer 1 Continuous Bar (parallel slanted/90° downward hooks at exterior ends) */}
                <path
                  strokeWidth={1.35 * swScale}
                  d={`${
                    rowLeftContinues
                      ? `M ${leftContX} ${yTop1}`
                      : buildLeftTopHookStart(yTop1, topInsetL1, hookDrop1, 3.0)
                  } ${
                    rowRightContinues
                      ? `L ${rightContX} ${yTop1}`
                      : buildRightTopHookEnd(yTop1, topInsetR1, hookDrop1, 3.0)
                  }`}
                />

                {/* Smooth curved cutoff hooks on Top Layer 1 (yTop1) when L1 bar count or diameter drops toward midspan */}
                {spanGeom.map((g, si) => {
                  const cut = spanCutoffs[si];
                  const { plan } = cut;
                  return (
                    <g key={`tl1-hooks-${rIdx}-${si}`}>
                      {plan.hasLeftTopL1Hook &&
                        renderCurvedHook(g.x + cut.topLeftCutPx, yTop1, 1, 1, `tl1h-l-${rIdx}-${si}`)}
                      {plan.hasRightTopL1Hook &&
                        renderCurvedHook(g.x + g.w - cut.topRightCutPx, yTop1, -1, 1, `tl1h-r-${rIdx}-${si}`)}
                    </g>
                  );
                })}

                {/* Physical Top Layer 2 Bars (yTop2) — drawn ONLY in zones where MIDAS/design actually has layers[1] > 0 */}
                {allTopL2 ? (
                  <path
                    strokeWidth={1.25 * swScale}
                    d={`${
                      rowLeftContinues
                        ? `M ${leftContX} ${yTop2}`
                        : buildLeftTopHookStart(yTop2, topInsetL2, hookDrop2, 2.5)
                    } ${
                      rowRightContinues
                        ? `L ${rightContX} ${yTop2}`
                        : buildRightTopHookEnd(yTop2, topInsetR2, hookDrop2, 2.5)
                    }`}
                  />
                ) : (
                  <>
                    {/* Spans where midspan physically has Top Layer 2 (or merged short span with L2) */}
                    {spanGeom.map((g, si) => {
                      const { plan } = spanCutoffs[si];
                      const spanContinuousL2 =
                        plan.midHasTopLayer2 ||
                        (plan.topEndMergedAcrossSpan && (plan.leftHasTopL2 || plan.rightHasTopL2));
                      if (!spanContinuousL2) return null;
                      const xL = si === 0 ? leftContX : g.x;
                      const xR = si === nSpans - 1 ? rightContX : g.x + g.w;
                      return (
                        <path
                          key={`tl2-cont-${rIdx}-${si}`}
                          strokeWidth={1.25 * swScale}
                          d={`${
                            si === 0 && !rowLeftContinues
                              ? buildLeftTopHookStart(yTop2, topInsetL2, hookDrop2, 2.5)
                              : `M ${xL} ${yTop2}`
                          } ${
                            si === nSpans - 1 && !rowRightContinues
                              ? buildRightTopHookEnd(yTop2, topInsetR2, hookDrop2, 2.5)
                              : `L ${xR} ${yTop2}`
                          }`}
                        />
                      );
                    })}

                    {/* Leftmost Top Layer 2 Bar (ONLY when leftmost end physically has topLayers[1] > 0) */}
                    {!spanCutoffs[0].plan.midHasTopLayer2 &&
                      !spanCutoffs[0].plan.topEndMergedAcrossSpan &&
                      spanCutoffs[0].plan.leftHasTopL2 && (() => {
                      const cut = spanCutoffs[0];
                      const cutRightX = cut.plan.hasLeftTopCut
                        ? spanGeom[0].x + cut.topLeftCutPx
                        : spanGeom[0].x + spanGeom[0].w;
                      return (
                        <path
                          strokeWidth={1.25 * swScale}
                          d={`${
                            rowLeftContinues
                              ? `M ${leftContX} ${yTop2}`
                              : buildLeftTopHookStart(yTop2, topInsetL2, hookDrop2, 2.5)
                          } L ${cutRightX} ${yTop2}`}
                        />
                      );
                    })()}

                    {/* Rightmost Top Layer 2 Bar (ONLY when rightmost end physically has topLayers[1] > 0, e.g. 2-D22) */}
                    {!spanCutoffs[nSpans - 1].plan.midHasTopLayer2 &&
                      !spanCutoffs[nSpans - 1].plan.topEndMergedAcrossSpan &&
                      spanCutoffs[nSpans - 1].plan.rightHasTopL2 && (() => {
                      const lastG = spanGeom[nSpans - 1];
                      const cut = spanCutoffs[nSpans - 1];
                      const cutLeftX = cut.plan.hasRightTopCut
                        ? lastG.x + lastG.w - cut.topRightCutPx
                        : lastG.x;
                      return (
                        <path
                          strokeWidth={1.25 * swScale}
                          d={`M ${cutLeftX} ${yTop2} ${
                            rowRightContinues
                              ? `L ${rightContX} ${yTop2}`
                              : buildRightTopHookEnd(yTop2, topInsetR2, hookDrop2, 2.5)
                          }`}
                        />
                      );
                    })()}

                    {/* Interior support physical Top Layer 2 bars (crossing column into adjacent spans with L2 > 0) */}
                    {spanGeom.map((g, si) => {
                      if (si === 0 || !joints[si].hasCol) return null;
                      const prevSpan = spanGeom[si - 1];
                      const prevCut = spanCutoffs[si - 1];
                      const curCut = spanCutoffs[si];
                      const needLeft =
                        !prevCut.plan.midHasTopLayer2 &&
                        !prevCut.plan.topEndMergedAcrossSpan &&
                        prevCut.plan.rightHasTopL2;
                      const needRight =
                        !curCut.plan.midHasTopLayer2 &&
                        !curCut.plan.topEndMergedAcrossSpan &&
                        curCut.plan.leftHasTopL2;
                      if (!needLeft && !needRight) return null;

                      const col = joints[si];
                      const colInset = Math.max(4, Math.min(7, col.w * 0.18));

                      if (needLeft && needRight) {
                        const xL = prevCut.plan.hasRightTopCut
                          ? prevSpan.x + prevSpan.w - prevCut.topRightCutPx
                          : prevSpan.x + prevSpan.w;
                        const xR = curCut.plan.hasLeftTopCut ? g.x + curCut.topLeftCutPx : g.x;
                        return (
                          <path
                            key={`tl2-int-${rIdx}-${si}`}
                            strokeWidth={1.25 * swScale}
                            d={`M ${xL} ${yTop2} L ${xR} ${yTop2}`}
                          />
                        );
                      }
                      if (needLeft) {
                        const xL = prevCut.plan.hasRightTopCut
                          ? prevSpan.x + prevSpan.w - prevCut.topRightCutPx
                          : prevSpan.x + prevSpan.w;
                        const xAnchor = col.x + col.w - colInset;
                        return (
                          <path
                            key={`tl2-intL-${rIdx}-${si}`}
                            strokeWidth={1.25 * swScale}
                            d={`M ${xL} ${yTop2} L ${xAnchor - 2} ${yTop2} Q ${xAnchor} ${yTop2} ${xAnchor} ${yTop2 + 2} L ${xAnchor} ${yTop2 + hookDrop2 * 0.75}`}
                          />
                        );
                      }
                      const xAnchor = col.x + colInset;
                      const xR = curCut.plan.hasLeftTopCut ? g.x + curCut.topLeftCutPx : g.x;
                      return (
                        <path
                          key={`tl2-intR-${rIdx}-${si}`}
                          strokeWidth={1.25 * swScale}
                          d={`M ${xAnchor} ${yTop2 + hookDrop2 * 0.75} L ${xAnchor} ${yTop2 + 2} Q ${xAnchor} ${yTop2} ${xAnchor + 2} ${yTop2} L ${xR} ${yTop2}`}
                        />
                      );
                    })}
                  </>
                )}

                {/* Bottom Layer 1 Continuous Bar (when adjacent span depths differ, BOTH beams anchor inside the interior column with 90° upward hooks) */}
                {(() => {
                  const intBotHookLeftStart = (
                    colIdx: number,
                    yBar: number,
                    rise: number,
                    bendR: number,
                    layerIndex: 0 | 1
                  ): string => {
                    const col = joints[colIdx];
                    const rr = Math.min(bendR, hookBendR1);
                    const intRise = rise * 0.82;
                    if (col.hasCol && col.w > 0) {
                      const topColInset = Math.max(4, Math.min(7, col.w * 0.18));
                      const stagger = Math.max(1.2, Math.min(col.w * 0.08, 3.2 * pxPerCm));
                      const baseInset = Math.max(topColInset + stagger, Math.min(col.w * 0.26, 10.5 * pxPerCm));
                      const extraInset =
                        layerIndex === 1 ? Math.max(1.5, Math.min(col.w * 0.12, 5.0 * pxPerCm)) : 0;
                      const colInset = Math.min(col.w * 0.38, baseInset + extraInset);
                      const xAnchorStart = col.x + colInset;
                      return `M ${xAnchorStart} ${yBar - intRise} L ${xAnchorStart} ${yBar - rr} Q ${xAnchorStart} ${yBar} ${xAnchorStart + rr} ${yBar}`;
                    }
                    const stepX = spanGeom[colIdx].x;
                    return `M ${stepX} ${yBar - intRise} L ${stepX} ${yBar - rr} Q ${stepX} ${yBar} ${stepX + rr} ${yBar}`;
                  };

                  const intBotHookRightEnd = (
                    colIdx: number,
                    yBar: number,
                    rise: number,
                    bendR: number,
                    layerIndex: 0 | 1
                  ): string => {
                    const col = joints[colIdx];
                    const rr = Math.min(bendR, hookBendR1);
                    const intRise = rise * 0.82;
                    if (col.hasCol && col.w > 0) {
                      const topColInset = Math.max(4, Math.min(7, col.w * 0.18));
                      const stagger = Math.max(1.2, Math.min(col.w * 0.08, 3.2 * pxPerCm));
                      const baseInset = Math.max(topColInset + stagger, Math.min(col.w * 0.26, 10.5 * pxPerCm));
                      const extraInset =
                        layerIndex === 1 ? Math.max(1.5, Math.min(col.w * 0.12, 5.0 * pxPerCm)) : 0;
                      const colInset = Math.min(col.w * 0.38, baseInset + extraInset);
                      const xAnchorEnd = col.x + col.w - colInset;
                      return `L ${xAnchorEnd - rr} ${yBar} Q ${xAnchorEnd} ${yBar} ${xAnchorEnd} ${yBar - rr} L ${xAnchorEnd} ${yBar - intRise}`;
                    }
                    const stepX = spanGeom[colIdx - 1].x + spanGeom[colIdx - 1].w;
                    return `L ${stepX - rr} ${yBar} Q ${stepX} ${yBar} ${stepX} ${yBar - rr} L ${stepX} ${yBar - intRise}`;
                  };

                  const buildSteppedBottomPath = (
                    getY: (idx: number) => number,
                    insetL: number,
                    insetR: number,
                    rise: number,
                    bendR: number,
                    layerIndex: 0 | 1
                  ): string => {
                    const y0 = getY(0);
                    const parts: string[] = [
                      rowLeftContinues
                        ? `M ${leftContX} ${y0}`
                        : buildLeftBotHookStart(y0, insetL, rise, bendR),
                    ];
                    let curY = y0;
                    for (let si = 0; si < nSpans - 1; si++) {
                      const nextY = getY(si + 1);
                      if (Math.abs(nextY - curY) > 0.25) {
                        // Left span bottom bar anchors near far-right of interior column with 90° upward hook
                        parts.push(intBotHookRightEnd(si + 1, curY, rise, bendR, layerIndex));
                        // Right span bottom bar anchors near far-left of interior column with 90° upward hook
                        parts.push(intBotHookLeftStart(si + 1, nextY, rise, bendR, layerIndex));
                        curY = nextY;
                      }
                    }
                    parts.push(
                      rowRightContinues
                        ? `L ${rightContX} ${curY}`
                        : buildRightBotHookEnd(curY, insetR, rise, bendR)
                    );
                    return parts.join(' ');
                  };

                  return (
                    <>
                      <path
                        strokeWidth={1.35 * swScale}
                        d={buildSteppedBottomPath(
                          (idx) => beamTopY + spanGeom[idx].hPx - barCoverPx,
                          botInsetL1,
                          botInsetR1,
                          botHookRise1,
                          hookBendR1,
                          0
                        )}
                      />

                      {/* Smooth curved cutoff hooks on Bottom Layer 1 (exact yB1 per span) */}
                      {spanGeom.map((g, si) => {
                        const cut = spanCutoffs[si];
                        const { plan } = cut;
                        const yB1 = beamTopY + g.hPx - barCoverPx;
                        return (
                          <g key={`bl1-hooks-${rIdx}-${si}`}>
                            {plan.hasLeftBotEndL1Hook &&
                              renderCurvedHook(g.x + cut.botEndLeftCutPx, yB1, 1, -1, `bl1h-el-${rIdx}-${si}`)}
                            {plan.hasRightBotEndL1Hook &&
                              renderCurvedHook(g.x + g.w - cut.botEndRightCutPx, yB1, -1, -1, `bl1h-er-${rIdx}-${si}`)}
                            {plan.hasLeftBotMidL1Hook &&
                              renderCurvedHook(g.x + cut.botMidLeftCutPx, yB1, -1, -1, `bl1h-ml-${rIdx}-${si}`)}
                            {plan.hasRightBotMidL1Hook &&
                              renderCurvedHook(g.x + g.w - cut.botMidRightCutPx, yB1, 1, -1, `bl1h-mr-${rIdx}-${si}`)}
                          </g>
                        );
                      })}

                      {/* Physical Bottom Layer 2 Bars (yBot2) — drawn ONLY where MIDAS/design actually has botLayers[1] > 0 */}
                      {allBotL2 ? (
                        <path
                          strokeWidth={1.25 * swScale}
                          d={buildSteppedBottomPath(
                            (idx) => beamTopY + spanGeom[idx].hPx - barCoverPx - layerGapPx,
                            botInsetL2,
                            botInsetR2,
                            botHookRise2,
                            hookBendR2,
                            1
                          )}
                        />
                      ) : (
                  spanGeom.map((g, si) => {
                    const cut = spanCutoffs[si];
                    const { plan } = cut;
                    const yB1 = beamTopY + g.hPx - barCoverPx;
                    const yB2 = yB1 - layerGapPx;
                    const leftDepthStep = si > 0 && Math.abs(g.hPx - spanGeom[si - 1].hPx) > 0.25;
                    const rightDepthStep =
                      si < nSpans - 1 && Math.abs(g.hPx - spanGeom[si + 1].hPx) > 0.25;
                    const spanHasFullBotL2 =
                      (plan.leftHasBotL2 && plan.midHasBotLayer2 && plan.rightHasBotL2) ||
                      (plan.botEndMergedAcrossSpan && (plan.leftHasBotL2 || plan.rightHasBotL2));

                    return (
                      <g key={`bl2-${rIdx}-${si}`}>
                        {spanHasFullBotL2 ? (
                          <path
                            strokeWidth={1.25 * swScale}
                            d={`${
                              si === 0 && !rowLeftContinues
                                ? buildLeftBotHookStart(yB2, botInsetL2, botHookRise2, 2.5)
                                : leftDepthStep
                                  ? intBotHookLeftStart(si, yB2, botHookRise2, hookBendR2, 1)
                                  : `M ${si === 0 ? leftContX : g.x} ${yB2}`
                            } ${
                              si === nSpans - 1 && !rowRightContinues
                                ? buildRightBotHookEnd(yB2, botInsetR2, botHookRise2, 2.5)
                                : rightDepthStep
                                  ? intBotHookRightEnd(si + 1, yB2, botHookRise2, hookBendR2, 1)
                                  : `L ${si === nSpans - 1 ? rightContX : g.x + g.w} ${yB2}`
                            }`}
                          />
                        ) : (
                          <>
                            {/* Midspan physical Layer 2 bottom bar (when mid has L2 > 0) */}
                            {plan.midHasBotLayer2 && (() => {
                              const cutL = !plan.leftHasBotL2 && plan.hasLeftBotMidCut;
                              const cutR = !plan.rightHasBotL2 && plan.hasRightBotMidCut;
                              const xStart = cutL
                                ? g.x + cut.botMidLeftCutPx
                                : si === 0
                                  ? rowLeftContinues
                                    ? leftContX
                                    : colLeftOuterX(yB2) + botInsetL2 * lenLeft
                                  : g.x;
                              const xEnd = cutR
                                ? g.x + g.w - cut.botMidRightCutPx
                                : si === nSpans - 1
                                  ? rowRightContinues
                                    ? rightContX
                                    : colRightOuterX(yB2) - botInsetR2 * lenRight
                                  : g.x + g.w;
                              const hookL = !plan.hasLeftBotMidCut && plan.leftHasBotL2 && si === 0 && !rowLeftContinues;
                              const hookR = !plan.hasRightBotMidCut && plan.rightHasBotL2 && si === nSpans - 1 && !rowRightContinues;
                              const intHookL = !cutL && leftDepthStep;
                              const intHookR = !cutR && rightDepthStep;
                              return (
                                <path
                                  strokeWidth={1.25 * swScale}
                                  d={`${
                                    hookL
                                      ? buildLeftBotHookStart(yB2, botInsetL2, botHookRise2, 2.2)
                                      : intHookL
                                        ? intBotHookLeftStart(si, yB2, botHookRise2, hookBendR2, 1)
                                        : `M ${xStart} ${yB2}`
                                  } ${
                                    hookR
                                      ? buildRightBotHookEnd(yB2, botInsetR2, botHookRise2, 2.2)
                                      : intHookR
                                        ? intBotHookRightEnd(si + 1, yB2, botHookRise2, hookBendR2, 1)
                                        : `L ${xEnd} ${yB2}`
                                  }`}
                                />
                              );
                            })()}

                            {/* Left-end physical Layer 2 bottom bar (ONLY if leftHasBotL2 && !midHasBotLayer2) */}
                            {plan.leftHasBotL2 && !plan.midHasBotLayer2 && (() => {
                              const cutX = plan.hasLeftBotEndCut ? g.x + cut.botEndLeftCutPx : g.x + g.w;
                              return (
                                <path
                                  strokeWidth={1.25 * swScale}
                                  d={`${
                                    si === 0 && !rowLeftContinues
                                      ? buildLeftBotHookStart(yB2, botInsetL2, botHookRise2, 2.2)
                                      : leftDepthStep
                                        ? intBotHookLeftStart(si, yB2, botHookRise2, hookBendR2, 1)
                                        : `M ${si === 0 ? leftContX : g.x - Math.min(joints[si].w * 0.5, 14)} ${yB2}`
                                  } L ${cutX} ${yB2}`}
                                />
                              );
                            })()}

                            {/* Right-end physical Layer 2 bottom bar (ONLY if rightHasBotL2 && !midHasBotLayer2) */}
                            {plan.rightHasBotL2 && !plan.midHasBotLayer2 && (() => {
                              const cutX = plan.hasRightBotEndCut ? g.x + g.w - cut.botEndRightCutPx : g.x;
                              return (
                                <path
                                  strokeWidth={1.25 * swScale}
                                  d={`M ${cutX} ${yB2} ${
                                    si === nSpans - 1 && !rowRightContinues
                                      ? buildRightBotHookEnd(yB2, botInsetR2, botHookRise2, 2.2)
                                      : rightDepthStep
                                        ? intBotHookRightEnd(si + 1, yB2, botHookRise2, hookBendR2, 1)
                                        : `L ${si === nSpans - 1 ? rightContX : g.x + g.w + Math.min(joints[si + 1].w * 0.5, 14)} ${yB2}`
                                  }`}
                                />
                              );
                            })()}
                          </>
                        )}
                      </g>
                    );
                  })
                )}
                    </>
                  );
                })()}
              </g>
            )}

            {/* === 3B. GREEN TOP & BOTTOM CUTOFF DISTANCE DIMENSIONS (MIDAS DShop / RC05) === */}
            {(layers.dim || layers.text) &&
              spanGeom.map((g, si) => {
                const cut = spanCutoffs[si];
                const { plan } = cut;
                const hasAnyTopCut = plan.hasLeftTopCut || plan.hasRightTopCut;
                const hasAnyBotCut =
                  plan.hasLeftBotMidCut ||
                  plan.hasRightBotMidCut ||
                  plan.hasLeftBotEndCut ||
                  plan.hasRightBotEndCut;
                if (!hasAnyTopCut && !hasAnyBotCut) return null;

                const dimFs = Math.max(3.6, Math.min(15, (g.w < 170 * annotScale ? 8.8 : 10.5) * annotScale));
                const maxTopRows = Math.max(
                  plan.topLeftLabels.length,
                  plan.topMidLabels.length,
                  plan.topRightLabels.length
                );
                const maxBotRows = Math.max(
                  plan.botLeftLabels.length,
                  plan.botMidLabels.length,
                  plan.botRightLabels.length
                );
                const yTopDim = beamTopY - (maxTopRows >= 2 ? topCutDimOffset : Math.min(topCutDimOffset, 30 * annotScale));
                const yTopExtBot = yTopDim + 10 * annotScale;
                const yTopExtTop = yTopDim;

                const beamBotY = beamTopY + g.hPx;
                const yBotDim = beamBotY + (maxBotRows >= 2 ? botCutDimOffset : Math.min(botCutDimOffset, 33 * annotScale));
                const yBotExtTop = yBotDim - 11 * annotScale;
                const yBotExtBot = yBotDim;
                const cutTick = Math.max(1.1, 2.8 * annotScale);
                const cutExtOver = cutTick * 0.9;
                const cutDimOver = cutTick * 0.85;

                const renderTopCutDim = (xa: number, xb: number, valCm: number, key: string) => {
                  const midX = (xa + xb) / 2;
                  return (
                    <g key={key}>
                      <line x1={xa} y1={yTopExtBot} x2={xa} y2={yTopExtTop - cutExtOver} stroke={elevColors.stirrup} strokeWidth={0.85 * swScale} />
                      <line x1={xb} y1={yTopExtBot} x2={xb} y2={yTopExtTop - cutExtOver} stroke={elevColors.stirrup} strokeWidth={0.85 * swScale} />
                      <line x1={xa - cutDimOver} y1={yTopDim} x2={xb + cutDimOver} y2={yTopDim} stroke={elevColors.stirrup} strokeWidth={0.9 * swScale} />
                      <line x1={xa - cutTick} y1={yTopDim + cutTick} x2={xa + cutTick} y2={yTopDim - cutTick} stroke={elevColors.stirrup} strokeWidth={1.15 * swScale} />
                      <line x1={xb - cutTick} y1={yTopDim + cutTick} x2={xb + cutTick} y2={yTopDim - cutTick} stroke={elevColors.stirrup} strokeWidth={1.15 * swScale} />
                      <text
                        x={midX}
                        y={yTopDim - 3.5 * annotScale}
                        textAnchor="middle"
                        fill={elevColors.stirrup}
                        fontSize={dimFs}
                        fontWeight="600"
                        fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                      >
                        {valCm}
                      </text>
                    </g>
                  );
                };

                const renderBotCutDim = (xa: number, xb: number, valCm: number, key: string) => {
                  const midX = (xa + xb) / 2;
                  return (
                    <g key={key}>
                      <line x1={xa} y1={yBotExtTop} x2={xa} y2={yBotExtBot + cutExtOver} stroke={elevColors.stirrup} strokeWidth={0.85 * swScale} />
                      <line x1={xb} y1={yBotExtTop} x2={xb} y2={yBotExtBot + cutExtOver} stroke={elevColors.stirrup} strokeWidth={0.85 * swScale} />
                      <line x1={xa - cutDimOver} y1={yBotDim} x2={xb + cutDimOver} y2={yBotDim} stroke={elevColors.stirrup} strokeWidth={0.9 * swScale} />
                      <line x1={xa - cutTick} y1={yBotDim + cutTick} x2={xa + cutTick} y2={yBotDim - cutTick} stroke={elevColors.stirrup} strokeWidth={1.15 * swScale} />
                      <line x1={xb - cutTick} y1={yBotDim + cutTick} x2={xb + cutTick} y2={yBotDim - cutTick} stroke={elevColors.stirrup} strokeWidth={1.15 * swScale} />
                      <text
                        x={midX}
                        y={yBotDim - 3.5 * annotScale}
                        textAnchor="middle"
                        fill={elevColors.stirrup}
                        fontSize={dimFs}
                        fontWeight="600"
                        fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                      >
                        {valCm}
                      </text>
                    </g>
                  );
                };

                return (
                  <g key={`cutdim-${rIdx}-${si}`}>
                    {plan.hasLeftTopCut &&
                      renderTopCutDim(g.x, g.x + cut.topLeftCutPx, plan.topLeftCutCm, `cutTL-${rIdx}-${si}`)}
                    {plan.hasRightTopCut &&
                      renderTopCutDim(
                        g.x + g.w - cut.topRightCutPx,
                        g.x + g.w,
                        plan.topRightCutCm,
                        `cutTR-${rIdx}-${si}`
                      )}
                    {plan.hasLeftBotMidCut &&
                      renderBotCutDim(
                        g.x,
                        g.x + cut.botMidLeftCutPx,
                        plan.botMidLeftCutFromColCm,
                        `cutBML-${rIdx}-${si}`
                      )}
                    {plan.hasRightBotMidCut &&
                      renderBotCutDim(
                        g.x + g.w - cut.botMidRightCutPx,
                        g.x + g.w,
                        plan.botMidRightCutFromColCm,
                        `cutBMR-${rIdx}-${si}`
                      )}
                    {plan.hasLeftBotEndCut &&
                      renderBotCutDim(
                        g.x,
                        g.x + cut.botEndLeftCutPx,
                        plan.botEndLeftCutCm,
                        `cutBEL-${rIdx}-${si}`
                      )}
                    {plan.hasRightBotEndCut &&
                      renderBotCutDim(
                        g.x + g.w - cut.botEndRightCutPx,
                        g.x + g.w,
                        plan.botEndRightCutCm,
                        `cutBER-${rIdx}-${si}`
                      )}
                  </g>
                );
              })}

            {/* === 4. GREEN 3-ZONE STIRRUP DIVIDERS + INLINE DOT-ENDED METRIC CALLOUTS === */}
            {layers.stirrup &&
              spanGeom.map((g, si) => {
                // First closed hoop strictly <= 5 cm from support face (規範 18.6.4.4)
                const firstOffsetCm = Math.min(5, g.span.firstStirrupOffsetCm ?? 5);
                const firstHoopPx = Math.min(g.endPx * 0.25, Math.max(1.2, firstOffsetCm * pxPerCm));
                const x0 = g.x + firstHoopPx;
                const x1 = g.x + g.endPx;
                const x2 = g.x + g.w - g.endPx;
                const x3 = g.x + g.w - firstHoopPx;
                const yDivTop = yTop1;
                const yDivBot = beamTopY + g.hPx - barCoverPx;
                const yMid = (yDivTop + yDivBot) / 2;

                const dMetric = g.span.stirrupBar.metricName;
                const sLeft = Math.max(1, g.span.stirrupSpacingLeftCm ?? g.span.stirrupSpacingEndCm);
                const sRight = Math.max(1, g.span.stirrupSpacingRightCm ?? g.span.stirrupSpacingEndCm);
                const sMid = Math.max(1, g.span.stirrupSpacingMidCm);
                const nLeft = Math.max(1, Math.ceil(Math.max(0, g.endCm - firstOffsetCm) / sLeft) + 1);
                const nRight = Math.max(1, Math.ceil(Math.max(0, g.endCm - firstOffsetCm) / sRight) + 1);

                const zones: Array<{ xa: number; xb: number; label: string }> = [
                  { xa: x0, xb: x1, label: `${nLeft}-${dMetric}@${sLeft}` },
                  { xa: x1, xb: x2, label: `${dMetric}@${sMid}` },
                  { xa: x2, xb: x3, label: `${nRight}-${dMetric}@${sRight}` },
                ];

                const stTick = Math.max(1.2, 3.0 * annotScale);
                const dividerXs = [x0, x1, x2, x3];

                return (
                  <g key={`stz-${rIdx}-${si}`}>
                    {/* 4 vertical green zone boundary dividers */}
                    {dividerXs.map((dx, di) => (
                      <line
                        key={`v-${di}`}
                        x1={dx}
                        y1={yDivTop}
                        x2={dx}
                        y2={yDivBot}
                        stroke={elevColors.stirrup}
                        strokeWidth={0.95 * swScale}
                      />
                    ))}

                    {/* Horizontal green mid-depth stirrup dimension line */}
                    {(layers.dim || layers.stirrup) && (
                      <line
                        x1={x0}
                        y1={yMid}
                        x2={x3}
                        y2={yMid}
                        stroke={elevColors.stirrup}
                        strokeWidth={0.9 * swScale}
                      />
                    )}

                    {/* 4 crisp 45° diagonal tick slashes at vertical divider intersections */}
                    {dividerXs.map((dx, di) => (
                      <line
                        key={`d-${di}`}
                        x1={dx - stTick}
                        y1={yMid + stTick}
                        x2={dx + stTick}
                        y2={yMid - stTick}
                        stroke={elevColors.stirrup}
                        strokeWidth={1.15 * swScale}
                      />
                    ))}

                    {/* Centered inline green stirrup text with crisp background mask */}
                    {layers.text &&
                      zones.map((z, zi) => {
                        const zw = z.xb - z.xa;
                        if (zw < 8 * annotScale) return null;
                        const maxFs = Math.min(16, 12 * annotScale, Math.max(3.4, (g.hPx - 2 * barCoverPx) * 0.45));
                        const idealFs = Math.min(maxFs, Math.max(3.2, (zw - 6 * annotScale) / (z.label.length * 0.6)));
                        const maskW = Math.min(zw - 4 * annotScale, z.label.length * idealFs * 0.56 + 4 * annotScale);
                        const cx = (z.xa + z.xb) / 2;
                        return (
                          <g key={`zl-${zi}`}>
                            {maskW > 3 && (
                              <rect
                                x={cx - maskW / 2}
                                y={yMid - idealFs * 0.6}
                                width={maskW}
                                height={idealFs * 1.2}
                                fill={elevColors.bg}
                                stroke="none"
                              />
                            )}
                            <text
                              x={cx}
                              y={yMid + idealFs * 0.35}
                              textAnchor="middle"
                              fill={elevColors.stirrup}
                              fontSize={idealFs}
                              fontWeight="500"
                              fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                            >
                              {z.label}
                            </text>
                          </g>
                        );
                      })}
                  </g>
                );
              })}

            {/* === 5. GREEN MAIN BAR LEADER FLAGS (ABOVE & BELOW BEAM) + CYAN UNDERLINED TITLES === */}
            {layers.text &&
              spanGeom.map((g, si) => {
                const { plan } = spanCutoffs[si];
                const topL = plan.topLeftLabels;
                const topM = plan.topMidLabels;
                const topR = plan.topRightLabels;
                const botL = plan.botLeftLabels;
                const botM = plan.botMidLabels;
                const botR = plan.botRightLabels;

                const topUniform = plan.topUniform;
                const botUniform = plan.botUniform;

                const flagFs = Math.max(
                  3.8,
                  Math.min(16, (g.w < 170 * annotScale ? 9.0 : g.w < 240 * annotScale ? 10.8 : 12.2) * annotScale)
                );
                const compactEndFs = Math.max(
                  3.6,
                  Math.min(flagFs, (g.w < 175 * annotScale ? 8.5 : 11) * annotScale)
                );
                const yBotSpan1 = beamTopY + g.hPx - barCoverPx;
                const yBotSpan2 = yBotSpan1 - layerGapPx;

                // Dots strictly match actual physical layers drawn in each zone (no phantom 2nd dot)
                const topLeftBarYs = plan.leftHasTopL2 || allTopL2 ? [yTop1, yTop2] : [yTop1];
                const topMidBarYs = plan.midHasTopLayer2 || allTopL2 ? [yTop1, yTop2] : [yTop1];
                const topRightBarYs = plan.rightHasTopL2 || allTopL2 ? [yTop1, yTop2] : [yTop1];

                const botLeftBarYs = plan.leftHasBotL2 || allBotL2 ? [yBotSpan1, yBotSpan2] : [yBotSpan1];
                const botMidBarYs = plan.midHasBotLayer2 || allBotL2 ? [yBotSpan1, yBotSpan2] : [yBotSpan1];
                const botRightBarYs = plan.rightHasBotL2 || allBotL2 ? [yBotSpan1, yBotSpan2] : [yBotSpan1];

                // Cyan underlined span title centered below beam
                const titleText = `${formatStoryMemberLabel(g.span.story, g.span.label)} (${g.span.b}x${g.span.h})`;
                const titleFs = Math.max(
                  5.2,
                  Math.min(22, (g.w < 150 * annotScale ? 11.5 : g.w < 220 * annotScale ? 14 : 16.5) * annotScale)
                );
                const titleCx = g.x + g.w / 2;
                const titleY =
                  beamTopY +
                  maxBeamPxH +
                  titleOffsetFromBeamBot +
                  (anyBottomCutDim ? 4 * annotScale : 0);
                const approxTitleW = Math.min(g.w * 0.94, titleText.length * titleFs * 0.54 + 10 * annotScale);

                const leftFlagX = g.x + Math.max(5 * annotScale, Math.min(g.endPx * 0.22, g.w * 0.06));
                const midFlagX = g.x + g.w * 0.46;
                const rightFlagX = g.x + g.w - Math.max(5 * annotScale, Math.min(g.endPx * 0.22, g.w * 0.06));

                return (
                  <g key={`flags-${rIdx}-${si}`}>
                    {/* Top Rebar Leader Flag(s) — Left End / Midspan / Right End */}
                    {topUniform ? (
                      <RebarLeaderFlag
                        x={midFlagX}
                        barYs={topMidBarYs}
                        labels={topM}
                        direction="up"
                        beamEdgeY={beamTopY}
                        color={elevColors.stirrup}
                        fontSize={flagFs}
                        annotScale={annotScale}
                      />
                    ) : (
                      <>
                        <RebarLeaderFlag
                          x={leftFlagX}
                          barYs={topLeftBarYs}
                          labels={topL}
                          direction="up"
                          beamEdgeY={beamTopY}
                          color={elevColors.stirrup}
                          fontSize={compactEndFs}
                          annotScale={annotScale}
                          align="right"
                        />
                        <RebarLeaderFlag
                          x={midFlagX}
                          barYs={topMidBarYs}
                          labels={topM}
                          direction="up"
                          beamEdgeY={beamTopY}
                          color={elevColors.stirrup}
                          fontSize={compactEndFs}
                          annotScale={annotScale}
                          align="right"
                        />
                        <RebarLeaderFlag
                          x={rightFlagX}
                          barYs={topRightBarYs}
                          labels={topR}
                          direction="up"
                          beamEdgeY={beamTopY}
                          color={elevColors.stirrup}
                          fontSize={compactEndFs}
                          annotScale={annotScale}
                          align="left"
                        />
                      </>
                    )}

                    {/* Bottom Rebar Leader Flag(s) — Left End / Midspan / Right End */}
                    {botUniform ? (
                      <RebarLeaderFlag
                        x={midFlagX}
                        barYs={botMidBarYs}
                        labels={botM}
                        direction="down"
                        beamEdgeY={beamTopY + g.hPx}
                        color={elevColors.stirrup}
                        fontSize={flagFs}
                        annotScale={annotScale}
                      />
                    ) : (
                      <>
                        <RebarLeaderFlag
                          x={leftFlagX}
                          barYs={botLeftBarYs}
                          labels={botL}
                          direction="down"
                          beamEdgeY={beamTopY + g.hPx}
                          color={elevColors.stirrup}
                          fontSize={compactEndFs}
                          annotScale={annotScale}
                          align="right"
                        />
                        <RebarLeaderFlag
                          x={midFlagX}
                          barYs={botMidBarYs}
                          labels={botM}
                          direction="down"
                          beamEdgeY={beamTopY + g.hPx}
                          color={elevColors.stirrup}
                          fontSize={compactEndFs}
                          annotScale={annotScale}
                          align="right"
                        />
                        <RebarLeaderFlag
                          x={rightFlagX}
                          barYs={botRightBarYs}
                          labels={botR}
                          direction="down"
                          beamEdgeY={beamTopY + g.hPx}
                          color={elevColors.stirrup}
                          fontSize={compactEndFs}
                          annotScale={annotScale}
                          align="left"
                        />
                      </>
                    )}

                    {/* Cyan Underlined Span Title: e.g. Roof B3 (40x55) */}
                    <text
                      x={titleCx}
                      y={titleY}
                      textAnchor="middle"
                      fill={elevColors.title}
                      fontSize={titleFs}
                      fontWeight={g.isSelected ? '700' : '500'}
                      fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                    >
                      {titleText}
                    </text>
                    <line
                      x1={titleCx - approxTitleW / 2}
                      y1={titleY + 4 * annotScale}
                      x2={titleCx + approxTitleW / 2}
                      y2={titleY + 4 * annotScale}
                      stroke={elevColors.title}
                      strokeWidth={(g.isSelected ? 1.6 : 1.15) * swScale}
                    />
                  </g>
                );
              })}
          </g>
        );
      })}
    </g>
  );
};

interface ComputedColumnTrueScaleLayout {
  elevScaleX: number;
  elevScaleY: number;
  secScale: number;
  rawScale: number;
  annScale: number;
  elevW: number;
  elevH: number;
  elevX: number;
  elevY: number;
  jointH: number;
  jointExt: number;
  loPx: number;
  cutR: number;
  cutLineLeftX: number;
  cutCircleCx: number;
  cutLineRightX: number;
  leftZoneDimExtStart: number;
  leftZoneDimX: number;
  leftTotalDimX: number;
  drawW: number;
  drawH: number;
  secOx: number;
  secEndOy: number;
  secMidOy: number;
  secCx: number;
  drawingBounds: { minX: number; minY: number; maxX: number; maxY: number };
}

function computeColumnTrueScaleLayout(
  design: ColumnRebarDesignResult,
  pxPerCm: number
): ComputedColumnTrueScaleLayout {
  // EXACT TRUE ISOTROPIC SCALE: 1 cm real === pxPerCm SVG units in BOTH X and Y for elevation & section
  const elevScaleX = pxPerCm;
  const elevScaleY = pxPerCm;
  const secScale = pxPerCm;
  const rawScale = pxPerCm / 0.8323;
  const annScale = Math.max(0.20, Math.min(2.2, rawScale));

  const elevW = design.b * elevScaleX;
  const elevH = design.lengthCm * elevScaleY;
  const jointH = Math.max(4, 50 * elevScaleY);
  const jointExt = Math.max(6, 60 * elevScaleX);
  const loPx = Math.min(elevH * 0.45, design.loCm * elevScaleY);

  const drawW = design.b * secScale;
  const drawH = design.h * secScale;

  // Scale-proportional horizontal layout keeping elevation + left Hn/4 & Hn chains + right cross-sections balanced
  const cutR = 12 * annScale;
  const cutLeftOffset = Math.max(jointExt * 0.45, 22 * annScale);
  const leftAnchorEdge = Math.max(jointExt, cutLeftOffset + cutR * 2);
  // Room on left for Hn/4 | 柱筋搭接範圍 (Hn/2) | Hn/4 chain + outer 柱淨高 Hn dimension
  const leftMarginToElev = leftAnchorEdge + 205 * annScale;
  const elevToSecGap = Math.max(jointExt + 60 * annScale, 515 * annScale - drawW / 2);
  const rightSecExtent = Math.max(drawW, 330 * annScale);
  const totalCompW = leftMarginToElev + elevW + elevToSecGap + rightSecExtent;

  const elevX = Math.round(700 - totalCompW / 2 + leftMarginToElev);
  const elevY = Math.round(420 - elevH / 2);

  const cutLineLeftX = elevX - cutLeftOffset;
  const cutCircleCx = cutLineLeftX - cutR;
  const cutLineRightX = elevX + elevW + 24 * annScale;
  const leftZoneDimExtStart = Math.min(elevX - jointExt, cutCircleCx - cutR) - 6 * annScale;
  const leftZoneDimX = leftZoneDimExtStart - 22 * annScale;
  const leftTotalDimX = leftZoneDimX - 88 * annScale;

  const secOx = Math.round(elevX + elevW + elevToSecGap);
  const secCx = secOx + drawW / 2;

  // Stack End-zone (剖面 A 端部圍束區) above Mid-zone (剖面 B 中央非圍束區) proportionally
  const secBlockGap = 178 * annScale;
  const totalRightH = drawH * 2 + secBlockGap + 150 * annScale;
  const secEndOy = Math.round(420 - totalRightH / 2);
  const secMidOy = secEndOy + drawH + secBlockGap;

  const minX = Math.min(leftTotalDimX - 105 * annScale, secOx - 60 * annScale);
  const maxX = Math.max(secOx + drawW + 40 * annScale, secCx + 190 * annScale, elevX + elevW + 310 * annScale);
  const minY = Math.min(elevY - jointH - 46 * annScale, secEndOy - 20 * annScale);
  const maxY = Math.max(elevY + elevH + jointH + 54 * annScale, secMidOy + drawH + 155 * annScale);

  return {
    elevScaleX,
    elevScaleY,
    secScale,
    rawScale,
    annScale,
    elevW,
    elevH,
    elevX,
    elevY,
    jointH,
    jointExt,
    loPx,
    cutR,
    cutLineLeftX,
    cutCircleCx,
    cutLineRightX,
    leftZoneDimExtStart,
    leftZoneDimX,
    leftTotalDimX,
    drawW,
    drawH,
    secOx,
    secEndOy,
    secMidOy,
    secCx,
    drawingBounds: { minX, minY, maxX, maxY },
  };
}

const Rc05ColumnContent: React.FC<{
  design: ColumnRebarDesignResult;
  params: ConcreteDesignParams;
  pal: Palette;
  layers: Rc05LayerVisibility;
  pxPerCm: number;
  scaleLabel: string;
}> = ({ design, params, pal, layers, pxPerCm, scaleLabel }) => {
  const H = design.lengthCm;
  const col = computeColumnTrueScaleLayout(design, pxPerCm);
  const {
    elevScaleX,
    elevScaleY,
    secScale,
    rawScale,
    annScale,
    elevW,
    elevH,
    elevX,
    elevY,
    jointH,
    jointExt,
    loPx,
    cutR,
    cutLineLeftX,
    cutCircleCx,
    cutLineRightX,
    leftZoneDimExtStart,
    leftZoneDimX,
    leftTotalDimX,
    drawW,
    drawH,
    secOx,
    secEndOy,
    secMidOy,
    secCx,
  } = col;
  const midStirrup = getColumnMidZoneStirrup(design);
  const lapPlan = computeColumnElevationLapSplicePlan(design, params);
  const lapBars = lapPlan.bars;

  // End-zone (lo) cross-section steel geometry
  const colSteelEnd = buildColumnCrossSectionSteelGeometry({
    b: design.b,
    h: design.h,
    cover: params.cover,
    stirrupDb: design.stirrupBar.db,
    mainDb: design.mainBar.db,
    nx: design.nx,
    ny: design.ny,
    legsX: design.legsX,
    legsY: design.legsY,
    barCoords: design.barCoords,
  });
  const colEndOuterHoopPath = primitivesToSvgPath(colSteelEnd.outerHoop, secOx, secEndOy, design.h, secScale);
  const colEndCrosstiesPath =
    colSteelEnd.crossties.length > 0
      ? primitivesToSvgPath(colSteelEnd.crossties, secOx, secEndOy, design.h, secScale)
      : '';

  // Mid-zone (non-confined) cross-section steel geometry
  const colSteelMid = buildColumnCrossSectionSteelGeometry({
    b: design.b,
    h: design.h,
    cover: params.cover,
    stirrupDb: midStirrup.stirrupBar.db,
    mainDb: design.mainBar.db,
    nx: design.nx,
    ny: design.ny,
    legsX: midStirrup.legsX,
    legsY: midStirrup.legsY,
    barCoords: design.barCoords,
  });
  const colMidOuterHoopPath = primitivesToSvgPath(colSteelMid.outerHoop, secOx, secMidOy, design.h, secScale);
  const colMidCrosstiesPath =
    colSteelMid.crossties.length > 0
      ? primitivesToSvgPath(colSteelMid.crossties, secOx, secMidOy, design.h, secScale)
      : '';

  // Scale-proportional bar diameters, covers, and line weights across 1:10 .. 1:100
  const barR = Math.max(0.28, (design.mainBar.db / 2) * secScale);
  const colCoverPx = Math.max(0.5, (params.cover + design.stirrupBar.db / 2) * elevScaleX);
  const swBase = Math.max(0.12, Math.min(2.4, rawScale));
  const swElevConc = 0.65 * swBase;
  const swElevStirrup = 0.42 * swBase;
  let minBarGapPx = elevW;
  for (let i = 1; i < lapBars.length; i++) {
    const gapPx = (lapBars[i].xCm - lapBars[i - 1].xCm) * elevScaleX;
    if (gapPx > 0.2 && gapPx < minBarGapPx) minBarGapPx = gapPx;
  }
  const swElevRebar = Math.max(
    0.14,
    Math.min(design.mainBar.db * elevScaleX * 0.42, 0.92 * swBase, Math.max(0.18, minBarGapPx * 0.14))
  );
  const swElevDim = 0.40 * swBase;
  const swSecConc = Math.max(0.12, 0.50 * secScale);
  const swSecHoop = Math.max(0.10, 0.40 * secScale);
  const swSecTie = Math.max(0.09, 0.34 * secScale);

  const cutBY = elevY + elevH * 0.5;
  const cutAY = Math.max(elevY + 4 * annScale, Math.min(elevY + loPx * 0.55, cutBY - cutR * 2.5));
  const yBarTop = elevY - jointH * 0.9;
  const yBarBot = elevY + elevH + jointH * 0.9;
  const toSvgY = (yCmFromBot: number) => elevY + (H - yCmFromBot) * elevScaleY;
  const lapTopSvgY = toSvgY(lapPlan.lapTopYCm);
  const lapBotSvgY = toSvgY(lapPlan.lapBotYCm);
  const spliceZoneTopSvgY = toSvgY(lapPlan.spliceZoneTopYCm);
  const spliceZoneBotSvgY = toSvgY(lapPlan.spliceZoneBotYCm);
  const subtitleY = elevY + elevH + jointH + 36 * annScale;

  const mainBarLabel = `${design.totalBars}-${design.mainBar.size}${
    design.innerBarCount && design.innerBarCount > 0
      ? `〔雙排 外${design.totalBars - design.innerBarCount}+內${design.innerBarCount}〕`
      : ''
  }`;

  return (
    <g>
      <g>
        <g>
      {/* === 1. COLUMN ELEVATION (LEFT, TRUE SCALE) === */}
      {layers.conc && (
        <g>
          {/* Top & Bottom Beam-Column Joint stubs */}
          <rect x={elevX - jointExt} y={elevY - jointH} width={elevW + jointExt * 2} height={jointH} fill={pal.concFill} stroke={pal.conc} strokeWidth={swElevConc} />
          <BreakLineV x={elevX - jointExt} y1={elevY - jointH} y2={elevY} stroke={pal.conc} strokeWidth={swElevConc * 0.85} scale={annScale} />
          <BreakLineV x={elevX + elevW + jointExt} y1={elevY - jointH} y2={elevY} stroke={pal.conc} strokeWidth={swElevConc * 0.85} scale={annScale} />

          <rect x={elevX - jointExt} y={elevY + elevH} width={elevW + jointExt * 2} height={jointH} fill={pal.concFill} stroke={pal.conc} strokeWidth={swElevConc} />
          <BreakLineV x={elevX - jointExt} y1={elevY + elevH} y2={elevY + elevH + jointH} stroke={pal.conc} strokeWidth={swElevConc * 0.85} scale={annScale} />
          <BreakLineV x={elevX + elevW + jointExt} y1={elevY + elevH} y2={elevY + elevH + jointH} stroke={pal.conc} strokeWidth={swElevConc * 0.85} scale={annScale} />

          {/* Column Shaft */}
          <rect x={elevX} y={elevY} width={elevW} height={elevH} fill={pal.concFill} stroke={pal.conc} strokeWidth={swElevConc} />
        </g>
      )}

      {/* Column Hoops (dense in top/bottom lo confinement zones AND across the central Hn/2 lap splice length) */}
      {layers.stirrup && (
        <g stroke={pal.stirrup} strokeWidth={swElevStirrup}>
          {lapPlan.hoopYsCm.map((yCm, i) => (
            <line key={i} x1={elevX + colCoverPx} y1={toSvgY(yCm)} x2={elevX + elevW - colCoverPx} y2={toSvgY(yCm)} />
          ))}
          {/* Joint hoops */}
          <line x1={elevX + colCoverPx} y1={elevY - jointH * 0.35} x2={elevX + elevW - colCoverPx} y2={elevY - jointH * 0.35} />
          <line x1={elevX + colCoverPx} y1={elevY - jointH * 0.7} x2={elevX + elevW - colCoverPx} y2={elevY - jointH * 0.7} />
        </g>
      )}

      {/* Vertical Main Bars: 50% spliced at Hn/2 (每2層搭接一次, 1:6 inward crank 0 TYP) + 50% continuous pass-through */}
      {layers.rebar && (
        <g stroke={pal.rebar} strokeWidth={swElevRebar} fill="none" strokeLinejoin="round" strokeLinecap="butt">
          {lapBars.map((bar) => {
            const px = elevX + bar.xCm * elevScaleX;
            if (!bar.hasSplice) {
              return <line key={`col-cont-${bar.index}`} x1={px} y1={yBarTop} x2={px} y2={yBarBot} />;
            }
            const pxInner = elevX + bar.innerXCm * elevScaleX;
            const barLapTopSvgY = toSvgY(bar.lapTopYCm);
            const barLapBotSvgY = toSvgY(bar.lapBotYCm);
            const barCrankTopSvgY = toSvgY(bar.crankTopYCm);
            return (
              <g key={`col-lap-${bar.index}`}>
                {/* Lower column bar rising straight along outer track and terminating at lap top */}
                <line x1={px} y1={yBarBot} x2={px} y2={barLapTopSvgY} />
                {/* Upper column bar coming down, 1:6 inward crank at lap top, tight contact lap (0 TYP) to lap bottom */}
                <path
                  d={`M ${px} ${yBarTop} L ${px} ${barCrankTopSvgY} L ${pxInner} ${barLapTopSvgY} L ${pxInner} ${barLapBotSvgY}`}
                />
              </g>
            );
          })}
        </g>
      )}

      {/* Right-Side Elevation Dimensions: Top lo, Central 搭接長度 (at Hn/2), Bottom lo */}
      <DimV
        y1={elevY}
        y2={elevY + loPx}
        xDim={elevX + elevW + 42 * annScale}
        xExtStart={elevX + elevW + 4 * annScale}
        label={`圍束區 lo=${design.loCm}cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm (${design.legsX}×${design.legsY}肢)`}
        labelLeft={false}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={lapTopSvgY}
        y2={lapBotSvgY}
        xDim={elevX + elevW + 42 * annScale}
        xExtStart={elevX + elevW + 4 * annScale}
        label={`搭接長度 lst=${lapPlan.lapLenCodeCm}cm (柱中 Hn/2)`}
        subLabel={`本層搭接 ${lapPlan.splicedBarCount}-${design.mainBar.size} (50%主筋 · 每2層交錯 · 搭接區@${lapPlan.lapHoopSpacingCm}cm)`}
        labelLeft={false}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={elevY + elevH - loPx}
        y2={elevY + elevH}
        xDim={elevX + elevW + 42 * annScale}
        xExtStart={elevX + elevW + 4 * annScale}
        label={`圍束區 lo=${design.loCm}cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm (${design.legsX}×${design.legsY}肢)`}
        labelLeft={false}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Left-Side Elevation Dimensions: Inner Hn/4 | 柱筋搭接範圍 (Hn/2) | Hn/4 + Outer 柱淨高 Hn */}
      <DimV
        y1={elevY}
        y2={spliceZoneTopSvgY}
        xDim={leftZoneDimX}
        xExtStart={leftZoneDimExtStart}
        label="Hn/4"
        labelLeft={true}
        compact={true}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={spliceZoneTopSvgY}
        y2={spliceZoneBotSvgY}
        xDim={leftZoneDimX}
        xExtStart={leftZoneDimExtStart}
        label="柱筋搭接範圍"
        subLabel="(Hn/2)"
        labelLeft={true}
        compact={true}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={spliceZoneBotSvgY}
        y2={elevY + elevH}
        xDim={leftZoneDimX}
        xExtStart={leftZoneDimExtStart}
        label="Hn/4"
        labelLeft={true}
        compact={true}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={elevY}
        y2={elevY + elevH}
        xDim={leftTotalDimX}
        xExtStart={leftZoneDimExtStart}
        label={`柱淨高 Hn=${H}cm`}
        labelLeft={true}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={elevX}
        x2={elevX + elevW}
        yDim={elevY - jointH - 22 * annScale}
        yExtStart={elevY - jointH - 4 * annScale}
        label={`柱寬 b = ${design.b} cm`}
        strokeWidth={swElevDim}
        scale={annScale}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Section Cut Symbols A-A (End lo) & B-B (Mid non-confined) horizontally across column */}
      {layers.symbol && (
        <g stroke={pal.symbol} fill="none">
          {[
            { tag: 'A', cy: cutAY },
            { tag: 'B', cy: cutBY },
          ].map(({ tag, cy }) => (
            <g key={`cut-${tag}`}>
              <line
                x1={cutLineLeftX}
                y1={cy}
                x2={cutLineRightX}
                y2={cy}
                strokeWidth={0.65 * swBase}
                strokeDasharray={`${6 * annScale} ${3 * annScale} ${2 * annScale} ${3 * annScale}`}
              />
              <circle cx={cutCircleCx} cy={cy} r={cutR} strokeWidth={0.75 * swBase} fill={pal.bg} />
              <line
                x1={cutCircleCx - cutR}
                y1={cy}
                x2={cutCircleCx + cutR}
                y2={cy}
                strokeWidth={0.6 * swBase}
              />
              <text
                x={cutCircleCx}
                y={cy - 2.6 * annScale}
                textAnchor="middle"
                fill={pal.symbol}
                stroke="none"
                fontSize={10.5 * annScale}
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {tag}
              </text>
              <text
                x={cutCircleCx}
                y={cy + 8.8 * annScale}
                textAnchor="middle"
                fill={pal.symbol}
                stroke="none"
                fontSize={7.4 * annScale}
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                SEC
              </text>
            </g>
          ))}
        </g>
      )}

      {/* Column Panel Subtitle */}
      {layers.text && (
        <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif">
          <text x={elevX + elevW / 2} y={subtitleY} textAnchor="middle" fill={pal.textSub} fontSize={14 * annScale} fontWeight="700">
            柱鋼筋配置詳圖 · {design.label} ({design.sectionLabel} · X({design.localAxisX ?? 'z'})/Y({design.localAxisY ?? 'y'}) β={Number((design.betaAngleDeg ?? 0).toFixed(1))}° · {scaleLabel})
          </text>
        </g>
      )}
        </g>
      </g>

      {/* === 2. RIGHT PANEL: END-ZONE 剖面 A (柱端部圍束區 lo) & MID-ZONE 剖面 B (柱中央非圍束區) === */}
      <g>
        {/* 2A. End-Zone Cross-Section (剖面 A · 端部圍束區 lo) */}
        <g>
          {layers.conc && (
            <rect
              x={secOx}
              y={secEndOy}
              width={drawW}
              height={drawH}
              fill={pal.concFill}
              stroke={pal.conc}
              strokeWidth={swSecConc}
            />
          )}
          {layers.stirrup && (
            <g stroke={pal.stirrup} fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d={colEndOuterHoopPath} strokeWidth={swSecHoop} />
              {colEndCrosstiesPath && <path d={colEndCrosstiesPath} strokeWidth={swSecTie} />}
            </g>
          )}
          {layers.rebar && (
            <g fill={pal.rebar} stroke="none">
              {design.barCoords.map((pt, i) => (
                <circle
                  key={`end-bar-${i}`}
                  cx={secOx + pt.x * secScale}
                  cy={secEndOy + (design.h - pt.y) * secScale}
                  r={barR}
                />
              ))}
            </g>
          )}
          <DimH
            x1={secOx}
            x2={secOx + drawW}
            yDim={secEndOy + drawH + 22 * annScale}
            yExtStart={secEndOy + drawH + 4 * annScale}
            label={`b = ${design.b} cm [X:${design.localAxisX ?? 'z'}]`}
            labelAbove={false}
            strokeWidth={swElevDim}
            scale={annScale}
            pal={pal}
            showDim={layers.dim}
            showText={layers.text}
          />
          <DimV
            y1={secEndOy}
            y2={secEndOy + drawH}
            xDim={secOx - 22 * annScale}
            xExtStart={secOx - 4 * annScale}
            label={`h = ${design.h} [Y:${design.localAxisY ?? 'y'}]`}
            labelLeft={true}
            strokeWidth={swElevDim}
            scale={annScale}
            pal={pal}
            showDim={layers.dim}
            showText={layers.text}
          />
          {layers.symbol && (
            <SectionTitleBubble
              x={secCx - 84 * annScale}
              y={secEndOy + drawH + 64 * annScale}
              title="剖面 A (柱端部)"
              tag="A"
              scaleText={scaleLabel}
              scale={annScale}
              strokeWidth={0.75 * swBase}
              pal={pal}
            />
          )}
          {layers.text && (
            <g fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace" fontSize={10.8 * annScale} fill={pal.text}>
              <text x={secCx} y={secEndOy + drawH + 100 * annScale} textAnchor="middle" fill={pal.rebar} fontSize={11.5 * annScale} fontWeight="700">
                主筋：{mainBarLabel} (Ast = {design.astProvided} cm²)
              </text>
              <text x={secCx} y={secEndOy + drawH + 118 * annScale} textAnchor="middle" fill={pal.textSub}>
                端部圍束箍筋：{design.stirrupBar.size}@{design.stirrupSpacingEndCm}cm ({design.legsX}×{design.legsY} 肢 · lo={design.loCm}cm)
              </text>
              {design.clause1845 && (
                <text x={secCx} y={secEndOy + drawH + 135 * annScale} textAnchor="middle" fill={pal.textSub} fontSize={9.6 * annScale}>
                  中心距/淨距 X:{design.clause1845.xFace.adjacentCtcCm}/{design.clause1845.xFace.adjacentClearCm} · Y:{design.clause1845.yFace.adjacentCtcCm}/{design.clause1845.yFace.adjacentClearCm}cm · hx={design.clause1845.hasHxEnd ? `${design.hxCm}cm` : '無(僅外箍筋)'} (§{design.clause1845.lateralSupportClause})
                </text>
              )}
            </g>
          )}
        </g>

        {/* 2B. Mid-Zone Cross-Section (剖面 B · 中央非圍束區) */}
        <g>
          {layers.conc && (
            <rect
              x={secOx}
              y={secMidOy}
              width={drawW}
              height={drawH}
              fill={pal.concFill}
              stroke={pal.conc}
              strokeWidth={swSecConc}
            />
          )}
          {layers.stirrup && (
            <g stroke={pal.stirrup} fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d={colMidOuterHoopPath} strokeWidth={swSecHoop} />
              {colMidCrosstiesPath && <path d={colMidCrosstiesPath} strokeWidth={swSecTie} />}
            </g>
          )}
          {layers.rebar && (
            <g fill={pal.rebar} stroke="none">
              {design.barCoords.map((pt, i) => (
                <circle
                  key={`mid-bar-${i}`}
                  cx={secOx + pt.x * secScale}
                  cy={secMidOy + (design.h - pt.y) * secScale}
                  r={barR}
                />
              ))}
            </g>
          )}
          <DimH
            x1={secOx}
            x2={secOx + drawW}
            yDim={secMidOy + drawH + 22 * annScale}
            yExtStart={secMidOy + drawH + 4 * annScale}
            label={`b = ${design.b} cm [X:${design.localAxisX ?? 'z'}]`}
            labelAbove={false}
            strokeWidth={swElevDim}
            scale={annScale}
            pal={pal}
            showDim={layers.dim}
            showText={layers.text}
          />
          <DimV
            y1={secMidOy}
            y2={secMidOy + drawH}
            xDim={secOx - 22 * annScale}
            xExtStart={secOx - 4 * annScale}
            label={`h = ${design.h} [Y:${design.localAxisY ?? 'y'}]`}
            labelLeft={true}
            strokeWidth={swElevDim}
            scale={annScale}
            pal={pal}
            showDim={layers.dim}
            showText={layers.text}
          />
          {layers.symbol && (
            <SectionTitleBubble
              x={secCx - 84 * annScale}
              y={secMidOy + drawH + 64 * annScale}
              title="剖面 B (柱中央)"
              tag="B"
              scaleText={scaleLabel}
              scale={annScale}
              strokeWidth={0.75 * swBase}
              pal={pal}
            />
          )}
          {layers.text && (
            <g fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace" fontSize={10.8 * annScale} fill={pal.text}>
              <text x={secCx} y={secMidOy + drawH + 100 * annScale} textAnchor="middle" fill={pal.rebar} fontSize={11.5 * annScale} fontWeight="700">
                主筋：{mainBarLabel} (本層搭接 {lapPlan.splicedBarCount}-{design.mainBar.size} · 50%每2層交錯)
              </text>
              <text x={secCx} y={secMidOy + drawH + 118 * annScale} textAnchor="middle" fill={pal.textSub}>
                中央箍筋：{midStirrup.stirrupBar.size}@{midStirrup.spacingCm}cm ({midStirrup.legsX}×{midStirrup.legsY} 肢) · 搭接區 @{lapPlan.lapHoopSpacingCm}cm
              </text>
              <text x={secCx} y={secMidOy + drawH + 138 * annScale} textAnchor="middle" fill={pal.text} fontSize={10.5 * annScale} fontWeight="600">
                Pu = {design.puKn} kN · Mu = {design.muKnm} kN·m · Vu = {design.vuKn} kN
              </text>
            </g>
          )}
        </g>
      </g>
    </g>
  );
};

export type CadSnapKind = 'END' | 'MID' | 'INT' | 'CEN';

export interface Rc05SnapPoint {
  x: number;
  y: number;
  kind: CadSnapKind;
  label: string;
}

/**
 * Compute exact SVG-space AutoCAD OSNAP targets (Endpoints, Midpoints, Intersections, Centers)
 * synchronized with the current beam/column drawing geometry and drawingScale.
 */
export function getRc05SnapPoints(
  design: RebarDesignResult,
  drawingScale: Rc05DrawingScale = 20,
  continuousSpans?: BeamRebarDesignResult[],
  sheetSize: Rc05SheetSize = 'A1',
  beamViewMode: Rc05BeamViewMode = 'elevation',
  allBeamDesigns?: BeamRebarDesignResult[],
  sectionSheetIndex = 0,
  storyOrder?: string[],
  continuousJointSupports?: boolean[],
  continuousJointWidthsCm?: number[],
  stackedElevationRows?: BeamElevationRowData[],
  continuousJointAxisLabels?: Array<string | null>,
  params?: ConcreteDesignParams,
  beamStyle: Rc05BeamStyle = 'girder'
): Rc05SnapPoint[] {
  const pts: Rc05SnapPoint[] = [];
  const pxPerCm = getPxPerCm(sheetSize, drawingScale);
  const frameSpec = RC05_SHEET_FRAMES[sheetSize];
  const borderInset = Math.round((frameSpec.marginMm / frameSpec.widthMm) * 1400);
  const innerInset = borderInset + 8;

  const pushRectSnaps = (rx: number, ry: number, rw: number, rh: number) => {
    const corners: Array<[number, number]> = [
      [rx, ry],
      [rx + rw, ry],
      [rx + rw, ry + rh],
      [rx, ry + rh],
    ];
    for (const [px, py] of corners) {
      pts.push({ x: px, y: py, kind: 'END', label: '端點 END' });
    }
    const mids: Array<[number, number]> = [
      [rx + rw / 2, ry],
      [rx + rw / 2, ry + rh],
      [rx, ry + rh / 2],
      [rx + rw, ry + rh / 2],
    ];
    for (const [px, py] of mids) {
      pts.push({ x: px, y: py, kind: 'MID', label: '中點 MID' });
    }
  };

  if (design.kind === 'beam') {
    const spans =
      continuousSpans && continuousSpans.length >= 2 ? continuousSpans : [design];

    if (beamViewMode === 'sections') {
      const sourceBeams =
        allBeamDesigns && allBeamDesigns.length > 0 ? allBeamDesigns : spans;
      const pages = buildBeamSectionSheets(sourceBeams, sheetSize, drawingScale, storyOrder);
      const safeIdx = Math.max(0, Math.min(sectionSheetIndex, pages.length - 1));
      const activePage = pages[safeIdx];
      if (activePage) {
        for (const row of activePage.rows) {
          for (const cx of activePage.colXs) {
            pushRectSnaps(cx - row.drawW / 2, row.topY, row.drawW, row.drawH);
            pts.push({ x: cx, y: row.topY + row.drawH / 2, kind: 'CEN', label: '中心 CEN' });
          }
        }
      }
    } else {
      const resolvedRows =
        stackedElevationRows && stackedElevationRows.length > 0
          ? stackedElevationRows
          : buildFallbackElevationRows(
              design,
              continuousSpans,
              continuousJointSupports,
              undefined,
              continuousJointAxisLabels,
              continuousJointWidthsCm,
              storyOrder
            );
      const layout = computeBeamElevationLayout(
        design,
        resolvedRows,
        innerInset,
        pxPerCm,
        params,
        beamStyle
      );
      for (const rl of layout.rows) {
        for (const jg of rl.joints) {
          if (!jg.hasCol) continue;
          const topY = rl.row.isTopStory ? rl.beamTopY : rl.beamTopY - rl.stubPx;
          const botY = rl.beamTopY + rl.maxBeamPxH + rl.stubPx;
          pushRectSnaps(jg.x, topY, jg.w, botY - topY);
        }
        for (const g of rl.spans) {
          pushRectSnaps(g.x, rl.beamTopY, g.w, g.hPx);
          const yMid = rl.beamTopY + g.hPx / 2;
          for (const ix of [g.x + g.endPx, g.x + g.w - g.endPx]) {
            pts.push({ x: ix, y: rl.beamTopY, kind: 'INT', label: '交點 INT' });
            pts.push({ x: ix, y: yMid, kind: 'INT', label: '交點 INT' });
            pts.push({ x: ix, y: rl.beamTopY + g.hPx, kind: 'INT', label: '交點 INT' });
          }
        }
      }
    }
  } else {
    const col = computeColumnTrueScaleLayout(design, pxPerCm);
    const {
      elevX,
      elevY,
      elevW,
      elevH,
      loPx,
      secOx,
      secEndOy,
      secMidOy,
      secCx,
      drawW,
      drawH,
      secScale,
    } = col;

    pushRectSnaps(elevX, elevY, elevW, elevH);
    for (const iy of [elevY + loPx, elevY + elevH - loPx]) {
      pts.push({ x: elevX, y: iy, kind: 'INT', label: '交點 INT' });
      pts.push({ x: elevX + elevW, y: iy, kind: 'INT', label: '交點 INT' });
    }

    for (const sy of [secEndOy, secMidOy]) {
      pushRectSnaps(secOx, sy, drawW, drawH);
      pts.push({ x: secCx, y: sy + drawH / 2, kind: 'CEN', label: '中心 CEN' });
      for (const bc of design.barCoords) {
        pts.push({
          x: secOx + bc.x * secScale,
          y: sy + (design.h - bc.y) * secScale,
          kind: 'CEN',
          label: '鋼筋圓心 CEN',
        });
      }
    }
  }

  return pts;
}
