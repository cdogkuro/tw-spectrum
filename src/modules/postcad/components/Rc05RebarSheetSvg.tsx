import React, { useEffect, useRef } from 'react';
import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  BeamZoneRebar,
  ColumnRebarDesignResult,
  computeGirderCutoffPlan,
  ConcreteDesignParams,
  isTopRoofStory,
  RebarDesignResult,
} from '../utils/twConcreteCode';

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
}> = ({ x, y1, y2, stroke }) => {
  const mid = (y1 + y2) / 2;
  const z = 5.5;
  const d = `M ${x} ${y1 - 6} L ${x} ${mid - 7} L ${x - z} ${mid - 2.5} L ${x + z} ${mid + 2.5} L ${x} ${mid + 7} L ${x} ${y2 + 6}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth="1.0" />;
};

/** RC05 Horizontal Dimension Line with solid triangular arrowheads */
const DimH: React.FC<{
  x1: number;
  x2: number;
  yDim: number;
  yExtStart: number;
  label: string;
  subLabel?: string;
  labelAbove?: boolean;
  compact?: boolean;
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
  pal,
  showDim,
  showText,
}) => {
  const a = compact ? 5.0 : 6.2;
  const h = compact ? 1.75 : 2.15;
  const dir = yDim < yExtStart ? -1 : 1;
  const midX = (x1 + x2) / 2;
  const mainFontSize = compact ? 10.5 : 12.5;
  const subFontSize = compact ? 9.5 : 11;
  const textY = labelAbove ? yDim - 6 : yDim + (compact ? 13 : 15);
  const subStep = compact ? 12.5 : 14.5;

  return (
    <g>
      {showDim && (
        <g stroke={pal.dim} strokeWidth="0.75" fill={pal.dim}>
          {/* Extension lines */}
          <line x1={x1} y1={yExtStart} x2={x1} y2={yDim + dir * 6} />
          <line x1={x2} y1={yExtStart} x2={x2} y2={yDim + dir * 6} />
          {/* Main dimension line */}
          <line x1={x1} y1={yDim} x2={x2} y2={yDim} />
          {/* Left arrowhead */}
          <polygon points={`${x1},${yDim} ${x1 + a},${yDim - h} ${x1 + a},${yDim + h}`} />
          {/* Right arrowhead */}
          <polygon points={`${x2},${yDim} ${x2 - a},${yDim - h} ${x2 - a},${yDim + h}`} />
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

/** RC05 Vertical Dimension Line with solid triangular arrowheads */
const DimV: React.FC<{
  y1: number;
  y2: number;
  xDim: number;
  xExtStart: number;
  label: string;
  subLabel?: string;
  labelLeft?: boolean;
  compact?: boolean;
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
  pal,
  showDim,
  showText,
}) => {
  const a = compact ? 5.0 : 6.2;
  const h = compact ? 1.75 : 2.15;
  const dir = xDim < xExtStart ? -1 : 1;
  const midY = (y1 + y2) / 2;
  const mainFontSize = compact ? 10.5 : 12.5;
  const subFontSize = compact ? 9.5 : 11;

  return (
    <g>
      {showDim && (
        <g stroke={pal.dim} strokeWidth="0.75" fill={pal.dim}>
          <line x1={xExtStart} y1={y1} x2={xDim + dir * 6} y2={y1} />
          <line x1={xExtStart} y1={y2} x2={xDim + dir * 6} y2={y2} />
          <line x1={xDim} y1={y1} x2={xDim} y2={y2} />
          <polygon points={`${xDim},${y1} ${xDim - h},${y1 + a} ${xDim + h},${y1 + a}`} />
          <polygon points={`${xDim},${y2} ${xDim - h},${y2 - a} ${xDim + h},${y2 - a}`} />
        </g>
      )}
      {showText && (
        <g
          fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif"
          textAnchor={labelLeft ? 'end' : 'start'}
        >
          <text
            x={labelLeft ? xDim - 7 : xDim + 7}
            y={midY + 4}
            fill={pal.text}
            fontSize={mainFontSize}
            fontWeight="600"
          >
            {label}
          </text>
          {subLabel && (
            <text
              x={labelLeft ? xDim - 7 : xDim + 7}
              y={midY + 18}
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

/** RC05 Section Detail Title Symbol (剖面名稱 + 青色底線 + 圓形標號) */
const SectionTitleBubble: React.FC<{
  x: number;
  y: number;
  title: string;
  tag: string;
  scaleText: string;
  pal: Palette;
}> = ({ x, y, title, tag, scaleText, pal }) => {
  const r = 15.5;
  const cx = x + 158;
  return (
    <g>
      <text
        x={x + 68}
        y={y - 6}
        textAnchor="middle"
        fill={pal.text}
        fontSize="13"
        fontWeight="700"
        fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif"
      >
        {title}
      </text>
      <line x1={x} y1={y} x2={cx - r} y2={y} stroke={pal.symbol} strokeWidth="1.15" />
      <circle cx={cx} cy={y} r={r} stroke={pal.symbol} strokeWidth="1.15" fill={pal.bg} />
      <line x1={cx - r} y1={y} x2={cx + r} y2={y} stroke={pal.symbol} strokeWidth="0.9" />
      <text
        x={cx}
        y={y - 3.5}
        textAnchor="middle"
        fill={pal.symbol}
        fontSize="11.5"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {tag}
      </text>
      <text
        x={cx}
        y={y + 10.5}
        textAnchor="middle"
        fill={pal.symbol}
        fontSize="8.8"
        fontWeight="600"
        fontFamily="JetBrains Mono, monospace"
      >
        {scaleText}
      </text>
    </g>
  );
};

/** RC05 Beam Cross-Section Detail (matching RC05 top-right "剖面 A" with slab shoulders, 135° hooks, alternating crossties & <=15cm callout) */
const Rc05BeamSectionDetail: React.FC<{
  cx: number;
  topY: number;
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  zone: BeamZoneRebar;
  tag: string;
  title: string;
  scaleText: string;
  pxPerCm: number;
  stirrupNote: string;
  pal: Palette;
  layers: Rc05LayerVisibility;
}> = ({
  cx,
  topY,
  b,
  h,
  cover,
  stirrupDb,
  zone,
  tag,
  title,
  scaleText,
  pxPerCm,
  stirrupNote,
  pal,
  layers,
}) => {
  const scale = pxPerCm;
  const drawW = b * scale;
  const drawH = h * scale;
  const ox = cx - drawW / 2;
  const oy = topY;
  const slabH = Math.min(drawH * 0.35, Math.max(14, 15 * scale));
  const slabExt = Math.min(44, Math.max(14, 22 * scale));
  const inset = (cover + stirrupDb / 2) * scale;
  const rTop = Math.max(2.2, (zone.topBar.db / 2) * scale);
  const rBot = Math.max(2.2, (zone.botBar.db / 2) * scale);

  const getRowXs = (count: number, db: number): number[] => {
    if (count <= 0) return [];
    const xStart = ox + (cover + stirrupDb + db / 2) * scale;
    const xEnd = ox + (b - cover - stirrupDb - db / 2) * scale;
    if (count === 1) return [ox + drawW / 2];
    return Array.from({ length: count }, (_, i) => xStart + ((xEnd - xStart) * i) / (count - 1));
  };

  const yTop1 = oy + (cover + stirrupDb + zone.topBar.db / 2) * scale;
  const yTop2 = yTop1 + Math.max(9, zone.topBar.db * 2.1 * scale);
  const yBot1 = oy + drawH - (cover + stirrupDb + zone.botBar.db / 2) * scale;
  const yBot2 = yBot1 - Math.max(9, zone.botBar.db * 2.1 * scale);

  const top1Xs = getRowXs(zone.topLayers[0], zone.topBar.db);
  const top2Xs = getRowXs(zone.topLayers[1], (zone.topBar2 || zone.topBar).db);
  const bot1Xs = getRowXs(zone.botLayers[0], zone.botBar.db);
  const bot2Xs = getRowXs(zone.botLayers[1], (zone.botBar2 || zone.botBar).db);
  const hasWaistBars = h > 90;

  // Alternating crosstie x positions (every other interior bar, per RC05 剖面附註 2)
  const tieXs: number[] = [];
  if (top1Xs.length >= 4) {
    for (let i = 1; i < top1Xs.length - 1; i += 2) {
      tieXs.push(top1Xs[i]);
    }
  } else if (top1Xs.length === 3) {
    tieXs.push(top1Xs[1]);
  }

  return (
    <g>
      {/* Concrete T-section with slab shoulders + break lines */}
      {layers.conc && (
        <g>
          <path
            d={`M ${ox - slabExt} ${oy} L ${ox + drawW + slabExt} ${oy}
                L ${ox + drawW + slabExt} ${oy + slabH} L ${ox + drawW} ${oy + slabH}
                L ${ox + drawW} ${oy + drawH} L ${ox} ${oy + drawH}
                L ${ox} ${oy + slabH} L ${ox - slabExt} ${oy + slabH} Z`}
            fill={pal.concFill}
            stroke={pal.conc}
            strokeWidth="1.25"
          />
          <BreakLineV x={ox - slabExt} y1={oy} y2={oy + slabH} stroke={pal.conc} />
          <BreakLineV x={ox + drawW + slabExt} y1={oy} y2={oy + slabH} stroke={pal.conc} />
        </g>
      )}

      {/* Closed seismic stirrup + 135-deg hook + alternating crossties */}
      {layers.stirrup && (
        <g stroke={pal.stirrup} strokeWidth="1.05" fill="none">
          <rect
            x={ox + inset}
            y={oy + inset}
            width={Math.max(6, drawW - inset * 2)}
            height={Math.max(6, drawH - inset * 2)}
            rx="4"
          />
          {/* 135-deg seismic hook at top-right */}
          <line
            x1={ox + drawW - inset}
            y1={oy + inset}
            x2={ox + drawW - inset - 10}
            y2={oy + inset + 10}
          />
          <line
            x1={ox + drawW - inset - 2.5}
            y1={oy + inset + 2}
            x2={ox + drawW - inset - 12.5}
            y2={oy + inset + 8.5}
          />
          {/* Alternating crossties (繫筋) */}
          {tieXs.map((tx, i) => (
            <g key={i}>
              <line x1={tx} y1={yTop1 - rTop} x2={tx} y2={yBot1 + rBot} strokeWidth="1.2" />
              {/* 135-deg top hook + 90-deg bottom hook */}
              <line x1={tx} y1={yTop1 - rTop} x2={tx + 6} y2={yTop1 + 5} strokeWidth="1.15" />
              <line x1={tx} y1={yBot1 + rBot} x2={tx + 6} y2={yBot1 + rBot} strokeWidth="1.15" />
            </g>
          ))}
        </g>
      )}

      {/* Main longitudinal bars */}
      {layers.rebar && (
        <g fill={pal.rebar} stroke={pal.bg} strokeWidth="0.7">
          {top1Xs.map((x, i) => (
            <circle key={`t1-${i}`} cx={x} cy={yTop1} r={rTop} />
          ))}
          {top2Xs.map((x, i) => (
            <circle key={`t2-${i}`} cx={x} cy={yTop2} r={rTop} />
          ))}
          {bot1Xs.map((x, i) => (
            <circle key={`b1-${i}`} cx={x} cy={yBot1} r={rBot} />
          ))}
          {bot2Xs.map((x, i) => (
            <circle key={`b2-${i}`} cx={x} cy={yBot2} r={rBot} />
          ))}
          {/* Waist bars if h > 90cm */}
          {hasWaistBars && (
            <>
              <circle cx={ox + inset + 5} cy={oy + drawH / 2} r={2.8} />
              <circle cx={ox + drawW - inset - 5} cy={oy + drawH / 2} r={2.8} />
            </>
          )}
        </g>
      )}

      {/* Dimensions: b, h, and clear spacing <=15cm */}
      <DimH
        x1={ox}
        x2={ox + drawW}
        yDim={oy + drawH + 17}
        yExtStart={oy + drawH + 3}
        label={`b=${b} (淨距≦15cm)`}
        labelAbove={false}
        compact={true}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={oy}
        y2={oy + drawH}
        xDim={ox - slabExt - 12}
        xExtStart={ox - 3}
        label={`h=${h}`}
        labelLeft={true}
        compact={true}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* RC05 Section Title Bubble */}
      {layers.symbol && (
        <SectionTitleBubble
          x={cx - 88}
          y={oy + drawH + 58}
          title={title}
          tag={tag}
          scaleText={scaleText}
          pal={pal}
        />
      )}

      {/* Rebar callout summary */}
      {layers.text && (
        <g
          fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace"
          fontSize="11.5"
          textAnchor="middle"
        >
          <text x={cx} y={oy + drawH + 88} fill={pal.rebar} fontWeight="600">
            上{' '}
            {zone.topLayers[1] > 0
              ? `${zone.topLayers[0]}-${zone.topBar.metricName}/${zone.topLayers[1]}-${(zone.topBar2 || zone.topBar).metricName}`
              : `${zone.topCount}-${zone.topBar.metricName}`}{' '}
            ({zone.topProvided.toFixed(1)}cm²) · 下{' '}
            {zone.botLayers[1] > 0
              ? `${zone.botLayers[0]}-${zone.botBar.metricName}/${zone.botLayers[1]}-${(zone.botBar2 || zone.botBar).metricName}`
              : `${zone.botCount}-${zone.botBar.metricName}`}{' '}
            ({zone.botProvided.toFixed(1)}cm²)
          </text>
          <text x={cx} y={oy + drawH + 106} fill={pal.textSub} fontSize="11">
            箍筋 {stirrupNote}
            {hasWaistBars ? ' · 兩側加腰筋 (#4@25)' : ''}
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
  topY: number;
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
}

/** Natural sort comparator for beam IDs (e.g., G1, G2, ..., G10, B1, B2...) */
export function sortBeamDesignsById(
  beams: BeamRebarDesignResult[],
  storyOrder?: string[]
): BeamRebarDesignResult[] {
  const storyRank = new Map<string, number>();
  storyOrder?.forEach((s, i) => storyRank.set(s, i));
  return [...beams].sort((a, b) => {
    if (a.story !== b.story) {
      const ra = storyRank.get(a.story);
      const rb = storyRank.get(b.story);
      if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
      const cmpStory = a.story.localeCompare(b.story, undefined, { numeric: true, sensitivity: 'base' });
      if (cmpStory !== 0) return cmpStory;
    }
    const cmpLabel = a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
    if (cmpLabel !== 0) return cmpLabel;
    return a.frameId.localeCompare(b.frameId, undefined, { numeric: true });
  });
}

/**
 * Automatically packs all beam cross-sections (grouped by Beam ID and classified into
 * 梁端左 / 跨中 / 梁端右) into 1 or more ISO sheets so nothing clips or overlaps.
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

  const headerTopY = innerInset + 10;
  const headerBottomY = headerTopY + 46;
  const contentStartY = headerBottomY + 20;
  const maxContentY = 812;
  const availH = Math.max(240, maxContentY - contentStartY);

  // Balanced visual range for cross-sections so sections are never tiny stamps or colliding
  const minSectionDrawH = 108;
  const minSectionDrawW = 68;
  const maxSectionDrawW = 196;
  const maxSectionDrawH = 190;
  const annotationReserveH = 132;
  const rowGap = 24;

  if (sorted.length === 0) {
    return [
      {
        pageIndex: 0,
        totalPages: 1,
        rows: [],
        headerTopY,
        headerBottomY,
        beamRangeLabel: '',
      },
    ];
  }

  const rawPages: Array<
    Array<{ beam: BeamRebarDesignResult; rowHeight: number; effectivePxPerCm: number; drawW: number; drawH: number }>
  > = [];
  let currentRows: Array<{
    beam: BeamRebarDesignResult;
    rowHeight: number;
    effectivePxPerCm: number;
    drawW: number;
    drawH: number;
  }> = [];
  let usedH = 0;

  for (const beam of sorted) {
    const safeB = Math.max(beam.b, 25);
    const safeH = Math.max(beam.h, 30);
    const liftedScale = Math.max(basePxPerCm, minSectionDrawH / safeH, minSectionDrawW / safeB);
    const maxScaleForW = maxSectionDrawW / safeB;
    const maxScaleForH = Math.max(0.25, Math.min(maxSectionDrawH, availH - annotationReserveH) / safeH);
    const effectivePxPerCm = Math.min(liftedScale, maxScaleForW, maxScaleForH);
    const drawW = beam.b * effectivePxPerCm;
    const drawH = beam.h * effectivePxPerCm;
    const rowHeight = Math.max(198, Math.ceil(drawH + annotationReserveH));

    const neededH = currentRows.length === 0 ? rowHeight : rowHeight + rowGap;
    if (currentRows.length > 0 && usedH + neededH > availH) {
      rawPages.push(currentRows);
      currentRows = [{ beam, rowHeight, effectivePxPerCm, drawW, drawH }];
      usedH = rowHeight;
    } else {
      currentRows.push({ beam, rowHeight, effectivePxPerCm, drawW, drawH });
      usedH += neededH;
    }
  }
  if (currentRows.length > 0) {
    rawPages.push(currentRows);
  }

  const totalPages = rawPages.length;
  return rawPages.map((pageRows, pageIndex) => {
    const totalRowsH =
      pageRows.reduce((acc, r) => acc + r.rowHeight, 0) + Math.max(0, pageRows.length - 1) * rowGap;
    const extraY = Math.max(0, Math.min(54, Math.floor((availH - totalRowsH) / 2)));
    let cursorY = contentStartY + extraY;

    const laidOutRows: BeamSectionSheetRowLayout[] = pageRows.map((r) => {
      const row: BeamSectionSheetRowLayout = {
        beam: r.beam,
        topY: cursorY,
        rowHeight: r.rowHeight,
        effectivePxPerCm: r.effectivePxPerCm,
        drawW: r.drawW,
        drawH: r.drawH,
      };
      cursorY += r.rowHeight + rowGap;
      return row;
    });

    const first = pageRows[0].beam;
    const last = pageRows[pageRows.length - 1].beam;
    const beamRangeLabel =
      pageRows.length === 1
        ? `${first.story} ${first.label}`
        : `${first.label} ~ ${last.label}`;

    return {
      pageIndex,
      totalPages,
      rows: laidOutRows,
      headerTopY,
      headerBottomY,
      beamRangeLabel,
    };
  });
}

interface Rc05RebarSheetSvgProps {
  design: RebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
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
      if (!el.hasAttribute('data-orig-saved')) {
        el.setAttribute('data-orig-saved', '1');
        el.setAttribute('data-orig-transform', el.getAttribute('transform') || '');
        el.setAttribute('data-orig-fill', el.getAttribute('fill') || '');
        el.setAttribute('data-orig-text', el.tagName.toLowerCase() === 'text' ? el.textContent || '' : '');
        el.setAttribute('data-orig-display', el.style.display || '');
      }
      const origTransform = el.getAttribute('data-orig-transform') || '';
      const origFill = el.getAttribute('data-orig-fill') || '';
      const origText = el.getAttribute('data-orig-text') || '';
      const origDisplay = el.getAttribute('data-orig-display') || '';
      const isText = el.tagName.toLowerCase() === 'text';
      const ov = entityOverrides[id];

      if (ov?.deleted) {
        el.style.display = 'none';
        return;
      }
      el.style.display = origDisplay;

      const dx = ov?.dx ?? 0;
      const dy = ov?.dy ?? 0;
      if (dx !== 0 || dy !== 0) {
        const prefix = origTransform ? `${origTransform} ` : '';
        el.setAttribute('transform', `${prefix}translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`);
      } else if (origTransform) {
        el.setAttribute('transform', origTransform);
      } else {
        el.removeAttribute('transform');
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
        el.textContent = ov?.text !== undefined ? ov.text : origText;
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
      viewBox="0 0 1400 960"
      className="w-full h-full select-none block"
      style={{ backgroundColor: pal.bg }}
    >
      {/* Subtle CAD Background Grid & Clip Paths */}
      <defs>
        <pattern id={`rc05-grid-${theme}`} width="28" height="28" patternUnits="userSpaceOnUse">
          <path d="M 28 0 L 0 0 0 28" fill="none" stroke={pal.grid} strokeWidth="0.55" />
        </pattern>
        <clipPath id="rc05-full-clip">
          <rect x={innerInset + 1} y={innerInset + 1} width={1400 - innerInset * 2 - 2} height={850 - innerInset} />
        </clipPath>
        <clipPath id="rc05-left-clip">
          <rect x={innerInset + 1} y={innerInset + 1} width={1014 - innerInset} height={850 - innerInset} />
        </clipPath>
        <clipPath id="rc05-right-clip">
          <rect x={1016} y={innerInset + 1} width={1400 - innerInset - 1017} height={850 - innerInset} />
        </clipPath>
      </defs>
      {!showLineweight && (
        <style>{`.rc05-cad-thin line, .rc05-cad-thin path, .rc05-cad-thin rect, .rc05-cad-thin polyline, .rc05-cad-thin circle { stroke-width: 0.85px !important; vector-effect: non-scaling-stroke; }`}</style>
      )}
      {showGrid && <rect data-cad-bg="true" x="0" y="0" width="1400" height="960" fill={`url(#rc05-grid-${theme})`} />}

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
          {/* Right-side sections divider (Column sheet only; Beam elevation & sections are separate full-width sheets) */}
          {design.kind === 'column' && (
            <line x1="1015" y1={innerInset} x2="1015" y2="852" stroke={pal.borderInner} strokeWidth="0.95" />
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

      {/* Main Content: Beam or Column (drawn to true real-world dimensions × pxPerCm) */}
      <g className={showLineweight ? undefined : 'rc05-cad-thin'}>
        {design.kind === 'beam' ? (
          <Rc05BeamContent
            design={design}
            continuousSpans={continuousSpans}
            continuousJointSupports={continuousJointSupports}
            continuousJointLabels={continuousJointLabels}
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
              : `${design.story} · ${design.label} (${design.sectionLabel})`}
          </text>

          {/* Col 2: Code & Materials */}
          <text x="376" y="881" fill={pal.textSub} fontSize="12" fontWeight="600">
            設計規範：建築物混凝土結構設計規範 (112年修訂 · {params.seismicClass})
          </text>
          <text x="376" y="926" fill={pal.text} fontSize="12.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            f&apos;c = {params.fc} kgf/cm² · fy = {params.fy} kgf/cm² · 保護層 = {params.cover} cm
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
  joints: ComputedJointGeom[];
  spans: ComputedSpanGeom[];
  totalLeftX: number;
  totalW: number;
}

interface ComputedElevationSheetLayout {
  rows: ComputedElevationRowLayout[];
  pxPerCmX: number;
  pxPerCmY: number;
}

function buildFallbackElevationRows(
  design: BeamRebarDesignResult,
  continuousSpans?: BeamRebarDesignResult[],
  continuousJointSupports?: boolean[],
  continuousJointLabels?: Array<string | null>,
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
      jointWidthsCm,
      jointLowerSlopes,
      jointUpperSlopes,
      leftContinues: spans[0]?.leftContinues,
      rightContinues: spans[nSpans - 1]?.rightContinues,
    },
  ];
}

function computeBeamElevationLayout(
  design: BeamRebarDesignResult,
  inputRows: BeamElevationRowData[],
  availElevW: number,
  innerInset: number,
  pxPerCm: number
): ComputedElevationSheetLayout {
  const safeRows = inputRows.length > 0 ? inputRows : buildFallbackElevationRows(design);
  const rowCount = safeRows.length;

  const rowTotalRealCm = safeRows.map((row) => {
    const nSpans = row.spans.length;
    const defColW = Math.max(50, Math.round(((row.spans[0]?.b || design.b) * 1.25) / 5) * 5);
    const totalSpanCm = row.spans.reduce((acc, s) => acc + Math.max(s.lengthCm, 50), 0);
    let totalColsCm = 0;
    for (let i = 0; i <= nSpans; i++) {
      const hasCol = i === 0 || i === nSpans ? true : Boolean(row.jointSupports[i] ?? true);
      if (!hasCol) continue;
      const w =
        row.jointWidthsCm[i] && row.jointWidthsCm[i] > 0
          ? row.jointWidthsCm[i]
          : i < nSpans && row.spans[i].leftColWidthCm
          ? row.spans[i].leftColWidthCm!
          : i > 0 && row.spans[i - 1].rightColWidthCm
          ? row.spans[i - 1].rightColWidthCm!
          : defColW;
      totalColsCm += w;
    }
    return totalSpanCm + totalColsCm;
  });

  const maxRealWidthCm = Math.max(...rowTotalRealCm, 200);
  const maxBeamCm = Math.max(
    ...safeRows.flatMap((r) => r.spans.map((s) => s.h)),
    40
  );

  // Horizontal scale fills the elevation width cleanly without ever clipping
  const maxFitPxX = availElevW / Math.max(maxRealWidthCm, 1);
  const comfortMinPxX = Math.min((availElevW * 0.88) / Math.max(maxRealWidthCm, 1), pxPerCm * 2.2);
  const pxPerCmX = Math.min(maxFitPxX, Math.max(pxPerCm, comfortMinPxX));

  // Sleek Taiwan CAD longitudinal beam proportion (~46-66px deep depending on row count)
  const targetBeamH = rowCount >= 3 ? 48 : rowCount === 2 ? 54 : 64;
  const pxPerCmY = Math.min(
    (targetBeamH + 14) / Math.max(maxBeamCm, 40),
    Math.max(pxPerCmX, targetBeamH / Math.max(maxBeamCm, 40))
  );

  const usableTop = innerInset + 18;
  const usableBottom = 834;
  const usableH = usableBottom - usableTop;
  const rowPitch = usableH / rowCount;

  const computedRows: ComputedElevationRowLayout[] = safeRows.map((row, rowIdx) => {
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

    const jointWidthsPx = jointWidthsCm.map((wCm, i) =>
      jointSupports[i] ? Math.max(18, wCm * pxPerCmX) : 0
    );
    const totalSpanPx = row.spans.reduce((acc, s) => acc + Math.max(s.lengthCm, 50) * pxPerCmX, 0);
    const totalW = totalSpanPx + jointWidthsPx.reduce((acc, w) => acc + w, 0);
    const totalLeftX = 700 - totalW / 2;

    const maxBeamPxH = Math.max(...row.spans.map((s) => s.h * pxPerCmY), 38);
    const minBeamPxH = Math.min(...row.spans.map((s) => s.h * pxPerCmY), maxBeamPxH);
    const stubPx = Math.max(15, Math.min(24, maxBeamPxH * 0.38));

    // Center each row inside its vertical slot, leaving space above for top bar flags & below for cyan title
    const slotCenterY =
      rowCount === 1
        ? 410
        : usableTop + rowPitch * (rowIdx + 0.5) - 6;
    const beamTopY = Math.round(slotCenterY - maxBeamPxH / 2);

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
      const colWpx = jointWidthsPx[idx] || 24;
      const maxSafeSlope = Math.min(1.1, (colWpx * 0.85) / Math.max(maxBeamPxH, 36));
      return Math.max(-maxSafeSlope, Math.min(maxSafeSlope, raw));
    };

    const jointLowerSlopesDraw = Array.from({ length: nSpans + 1 }, (_, i) =>
      jointSupports[i] ? resolveJointSlope(i, 'lower') : 0
    );
    const jointUpperSlopesDraw = Array.from({ length: nSpans + 1 }, (_, i) =>
      jointSupports[i] ? resolveJointSlope(i, 'upper') : 0
    );

    // Shift row slightly inward if leftmost/rightmost slanted column stub extends near frame border
    const leftSlantOverhang =
      Math.max(0, -jointLowerSlopesDraw[0] * stubPx, -jointUpperSlopesDraw[0] * stubPx);
    const rightSlantOverhang =
      Math.max(0, jointLowerSlopesDraw[nSpans] * stubPx, jointUpperSlopesDraw[nSpans] * stubPx);
    let adjustedLeftX = totalLeftX;
    if (adjustedLeftX - leftSlantOverhang < innerInset + 22) {
      adjustedLeftX = innerInset + 22 + leftSlantOverhang;
    } else if (adjustedLeftX + totalW + rightSlantOverhang > 1400 - innerInset - 22) {
      adjustedLeftX = Math.max(
        innerInset + 22 + leftSlantOverhang,
        1400 - innerInset - 22 - totalW - rightSlantOverhang
      );
    }

    const joints: ComputedJointGeom[] = [];
    const spans: ComputedSpanGeom[] = [];
    let cursorX = adjustedLeftX;
    for (let i = 0; i < nSpans; i++) {
      const hasCol = jointSupports[i];
      const jw = jointWidthsPx[i];
      joints.push({
        x: cursorX,
        w: jw,
        wCm: jointWidthsCm[i],
        hasCol,
        label: row.jointLabels[i] ?? null,
        lowerSlope: jointLowerSlopesDraw[i],
        upperSlope: jointUpperSlopesDraw[i],
      });
      cursorX += jw;

      const sp = row.spans[i];
      const spLen = Math.max(sp.lengthCm, 50);
      const spW = spLen * pxPerCmX;
      const hPx = Math.max(36, sp.h * pxPerCmY);
      const endCm = Math.min(sp.endZoneLengthCm, Math.floor(spLen * 0.42));
      const midCm = Math.max(0, sp.lengthCm - endCm * 2);
      // Ensure confinement zone has readable width (~22% to 35% of span) while honoring actual endCm
      const rawEndPx = endCm * pxPerCmX;
      const endPx = Math.max(Math.min(spW * 0.28, 72), Math.min(spW * 0.36, rawEndPx));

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
      w: jointWidthsPx[nSpans],
      wCm: jointWidthsCm[nSpans],
      hasCol: true,
      label: row.jointLabels[nSpans] ?? null,
      lowerSlope: jointLowerSlopesDraw[nSpans],
      upperSlope: jointUpperSlopesDraw[nSpans],
    });

    return {
      row,
      beamTopY,
      maxBeamPxH,
      minBeamPxH,
      stubPx,
      joints,
      spans,
      totalLeftX: adjustedLeftX,
      totalW,
    };
  });

  return { rows: computedRows, pxPerCmX, pxPerCmY };
}

/** Crisp horizontal yellow zigzag break-line matching AutoCAD column cut style */
const CadZigzagBreakH: React.FC<{
  x1: number;
  x2: number;
  y: number;
  stroke: string;
}> = ({ x1, x2, y, stroke }) => {
  const mid = (x1 + x2) / 2;
  const w = Math.max(8, x2 - x1);
  const ext = Math.min(7, Math.max(4, w * 0.14));
  const halfZig = Math.min(4.2, Math.max(2.4, w * 0.09));
  const z = 4.2;
  const d = `M ${x1 - ext} ${y} L ${mid - halfZig * 1.5} ${y} L ${mid - halfZig * 0.6} ${y - z} L ${mid + halfZig * 0.6} ${y + z} L ${mid + halfZig * 1.5} ${y} L ${x2 + ext} ${y}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth="1.2" strokeLinejoin="miter" />;
};

/** Crisp vertical magenta zigzag break-line matching AutoCAD continuing beam cut style */
const CadZigzagBreakV: React.FC<{
  x: number;
  y1: number;
  y2: number;
  stroke: string;
}> = ({ x, y1, y2, stroke }) => {
  const mid = (y1 + y2) / 2;
  const h = Math.max(12, y2 - y1);
  const ext = Math.min(6, Math.max(3.5, h * 0.12));
  const halfZig = Math.min(4.0, Math.max(2.2, h * 0.085));
  const z = 4.0;
  const d = `M ${x} ${y1 - ext} L ${x} ${mid - halfZig * 1.5} L ${x - z} ${mid - halfZig * 0.6} L ${x + z} ${mid + halfZig * 0.6} L ${x} ${mid + halfZig * 1.5} L ${x} ${y2 + ext}`;
  return <path d={d} fill="none" stroke={stroke} strokeWidth="1.25" strokeLinejoin="miter" />;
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
  align?: 'right' | 'left';
}> = ({ x, barYs, labels, direction, beamEdgeY, color, fontSize, align = 'right' }) => {
  if (labels.length === 0) return null;
  const tickLen = Math.max(7, fontSize * 0.85);
  const rowStep = fontSize + 2.5;
  const sign = align === 'left' ? -1 : 1;
  const tickYs =
    direction === 'up'
      ? labels.map((_, i) => beamEdgeY - 12 - (labels.length - 1 - i) * rowStep)
      : labels.map((_, i) => beamEdgeY + 14 + i * rowStep);

  const startBarY =
    direction === 'up'
      ? Math.max(...barYs)
      : Math.min(...barYs);
  const endStemY =
    direction === 'up'
      ? Math.min(...tickYs)
      : Math.max(...tickYs);

  return (
    <g>
      {/* Vertical green leader stem */}
      <line x1={x} y1={startBarY} x2={x} y2={endStemY} stroke={color} strokeWidth="1.05" />
      {/* Filled green dot(s) directly on red rebar line(s) */}
      {barYs.map((by, idx) => (
        <circle key={`dot-${idx}`} cx={x} cy={by} r={1.85} fill={color} stroke="none" />
      ))}
      {/* Horizontal tick + green metric text per physical layer */}
      {labels.map((lbl, idx) => {
        const ty = tickYs[idx];
        return (
          <g key={`lbl-${idx}`}>
            <line x1={x} y1={ty} x2={x + sign * tickLen} y2={ty} stroke={color} strokeWidth="1.05" />
            <text
              x={x + sign * (tickLen + 2)}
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
  continuousJointWidthsCm,
  stackedElevationRows,
  storyOrder,
  sectionPage,
  totalBeamCount,
  sectionScopeLabel,
  innerInset,
  params,
  beamStyle: _beamStyle,
  beamViewMode,
  theme,
  pal,
  layers,
  pxPerCm,
  drawingScale,
  scaleLabel,
}) => {
  void _beamStyle;
  const spans =
    continuousSpans && continuousSpans.length >= 2 ? continuousSpans : [design];
  void spans;

  // === DEDICATED FULL-WIDTH CONSOLIDATED BEAM CROSS-SECTIONS SHEET (所有梁橫斷面集中分類與自動分頁) ===
  if (beamViewMode === 'sections' && sectionPage) {
    const [colLeftX, colMidX, colRightX] = BEAM_SECTION_COL_XS;
    const leftEdge = innerInset + 14;
    const rightEdge = 1400 - innerInset - 14;
    const idColDividerX = 212;
    const col12DividerX = (colLeftX + colMidX) / 2;
    const col23DividerX = (colMidX + colRightX) / 2;
    const { headerTopY, headerBottomY, rows, pageIndex, totalPages, beamRangeLabel } = sectionPage;

    return (
      <g clipPath="url(#rc05-full-clip)">
        {/* Classification Table Header Bar (梁編號 | 梁端斷面(左端) | 中間斷面(跨中) | 梁端斷面(右端)) */}
        {layers.border && (
          <g>
            <rect
              x={leftEdge}
              y={headerTopY}
              width={rightEdge - leftEdge}
              height={headerBottomY - headerTopY}
              fill={pal.concFill}
              stroke={pal.borderInner}
              strokeWidth="0.75"
            />
            <line x1={idColDividerX} y1={headerTopY} x2={idColDividerX} y2="818" stroke={pal.borderInner} strokeWidth="0.55" strokeOpacity="0.65" />
            <line x1={col12DividerX} y1={headerTopY} x2={col12DividerX} y2="818" stroke={pal.borderInner} strokeWidth="0.45" strokeDasharray="4 4" strokeOpacity="0.45" />
            <line x1={col23DividerX} y1={headerTopY} x2={col23DividerX} y2="818" stroke={pal.borderInner} strokeWidth="0.45" strokeDasharray="4 4" strokeOpacity="0.45" />
          </g>
        )}

        {layers.text && (
          <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif" textAnchor="middle">
            <text x={(leftEdge + idColDividerX) / 2} y={headerTopY + 19} fill={pal.text} fontSize="13.5" fontWeight="700">
              梁編號分類
            </text>
            <text x={(leftEdge + idColDividerX) / 2} y={headerTopY + 36} fill={pal.textSub} fontSize="10.8" fontFamily="JetBrains Mono, monospace">
              樓層 · 斷面 b×h
            </text>

            <text x={colLeftX} y={headerTopY + 19} fill={pal.symbol} fontSize="13.5" fontWeight="700">
              梁端斷面（左端 I）
            </text>
            <text x={colLeftX} y={headerTopY + 36} fill={pal.textSub} fontSize="10.8">
              支承負彎矩 · 箍筋圍束區 (2h)
            </text>

            <text x={colMidX} y={headerTopY + 19} fill={pal.text} fontSize="13.5" fontWeight="700">
              中間斷面（跨中 M）
            </text>
            <text x={colMidX} y={headerTopY + 36} fill={pal.textSub} fontSize="10.8">
              跨中正彎矩 · 非圍束區
            </text>

            <text x={colRightX} y={headerTopY + 19} fill={pal.symbol} fontSize="13.5" fontWeight="700">
              梁端斷面（右端 J）
            </text>
            <text x={colRightX} y={headerTopY + 36} fill={pal.textSub} fontSize="10.8">
              支承負彎矩 · 箍筋圍束區 (2h)
            </text>
          </g>
        )}

        {/* Paginated Beam Rows Classified by Beam ID */}
        {rows.map((row, rowIdx) => {
          const { beam: sp, topY: rowY, effectivePxPerCm, drawH } = row;
          const isSel = sp.frameId === design.frameId;
          const isAutoScaled = Math.abs(effectivePxPerCm - pxPerCm) > pxPerCm * 0.02;
          const rowScaleText = isAutoScaled
            ? `1:${Math.max(1, Math.round((drawingScale * pxPerCm) / effectivePxPerCm))}`
            : scaleLabel;
          const labelMidY = rowY + Math.max(30, drawH / 2);

          return (
            <g key={sp.frameId}>
              {/* Horizontal row divider between beam IDs */}
              {rowIdx > 0 && layers.border && (
                <line
                  x1={leftEdge}
                  y1={rowY - 12}
                  x2={rightEdge}
                  y2={rowY - 12}
                  stroke={pal.borderInner}
                  strokeWidth="0.7"
                  strokeDasharray="6 4"
                  strokeOpacity="0.65"
                />
              )}

              {/* Left Beam ID Classification Cell */}
              {layers.text && (
                <g fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace">
                  {isSel && (
                    <rect
                      x={leftEdge + 4}
                      y={rowY - 2}
                      width={idColDividerX - leftEdge - 10}
                      height={Math.max(102, drawH + 44)}
                      rx="3"
                      fill={pal.symbol}
                      fillOpacity="0.08"
                      stroke={pal.symbol}
                      strokeWidth="0.9"
                      strokeOpacity="0.7"
                    />
                  )}
                  <text
                    x={leftEdge + 14}
                    y={labelMidY - 12}
                    fill={isSel ? pal.symbol : pal.text}
                    fontSize="15"
                    fontWeight="700"
                  >
                    {isSel ? `▶ ${sp.label}` : sp.label}
                  </text>
                  <text x={leftEdge + 14} y={labelMidY + 9} fill={pal.titleAccent} fontSize="11.5" fontWeight="600">
                    {sp.story} · {sp.sectionLabel}
                  </text>
                  <text x={leftEdge + 14} y={labelMidY + 27} fill={pal.textSub} fontSize="10.8">
                    跨距 {sp.lengthCm} cm
                  </text>
                  <text x={leftEdge + 14} y={labelMidY + 44} fill={pal.textSub} fontSize="10.2">
                    端箍 @{sp.stirrupSpacingEndCm} / 中 @{sp.stirrupSpacingMidCm}
                  </text>
                </g>
              )}

              {/* Column 1: Left End Section (梁端斷面 左端) */}
              <Rc05BeamSectionDetail
                cx={colLeftX}
                topY={rowY}
                b={sp.b}
                h={sp.h}
                cover={params.cover}
                stirrupDb={sp.stirrupBar.db}
                zone={sp.zones.left}
                tag="端L"
                title={`${sp.label} 梁端(左)`}
                scaleText={rowScaleText}
                pxPerCm={effectivePxPerCm}
                stirrupNote={`${sp.stirrupBar.size}@${sp.stirrupSpacingEndCm}cm`}
                pal={pal}
                layers={layers}
              />

              {/* Column 2: Midspan Section (中間斷面 跨中) */}
              <Rc05BeamSectionDetail
                cx={colMidX}
                topY={rowY}
                b={sp.b}
                h={sp.h}
                cover={params.cover}
                stirrupDb={sp.stirrupBar.db}
                zone={sp.zones.mid}
                tag="中M"
                title={`${sp.label} 中間(跨中)`}
                scaleText={rowScaleText}
                pxPerCm={effectivePxPerCm}
                stirrupNote={`${sp.stirrupBar.size}@${sp.stirrupSpacingMidCm}cm`}
                pal={pal}
                layers={layers}
              />

              {/* Column 3: Right End Section (梁端斷面 右端) */}
              <Rc05BeamSectionDetail
                cx={colRightX}
                topY={rowY}
                b={sp.b}
                h={sp.h}
                cover={params.cover}
                stirrupDb={sp.stirrupBar.db}
                zone={sp.zones.right}
                tag="端R"
                title={`${sp.label} 梁端(右)`}
                scaleText={rowScaleText}
                pxPerCm={effectivePxPerCm}
                stirrupNote={`${sp.stirrupBar.size}@${sp.stirrupSpacingEndCm}cm`}
                pal={pal}
                layers={layers}
              />
            </g>
          );
        })}

        {/* Sheet Footer Subtitle */}
        {layers.text && (
          <text
            x="700"
            y="839"
            textAnchor="middle"
            fill={pal.textSub}
            fontSize="14"
            fontWeight="700"
            fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif"
          >
            梁配筋橫斷面圖集（{sectionScopeLabel || '全部樓層'} · {beamRangeLabel} · 共 {totalBeamCount} 支梁 · 第 {pageIndex + 1} / {totalPages} 張 · {scaleLabel}）
          </text>
        )}
      </g>
    );
  }

  // === DEDICATED FULL-WIDTH TAIWAN CAD BEAM LONGITUDINAL ELEVATION SHEET ===
  // Matches authentic AutoCAD continuous RC beam elevation style:
  // Pure black background, Yellow columns with zigzag break lines (top story flush),
  // Magenta beam concrete outlines, Red longitudinal bars with nested 90° hooks,
  // Green 3-zone stirrup dividers + inline dot-ended D-metric callouts + stacked bar leader flags,
  // Cyan underlined "{story} {label} ({b}x{h})" span titles.
  const availElevW = Math.max(1080, 1400 - innerInset * 2 - 80);
  const elevColors = BEAM_ELEV_COLORS[theme];
  const resolvedRows =
    stackedElevationRows && stackedElevationRows.length > 0
      ? stackedElevationRows
      : buildFallbackElevationRows(
          design,
          continuousSpans,
          continuousJointSupports,
          continuousJointLabels,
          continuousJointWidthsCm,
          storyOrder
        );

  const layout = computeBeamElevationLayout(
    design,
    resolvedRows,
    availElevW,
    innerInset,
    pxPerCm
  );

  return (
    <g clipPath="url(#rc05-full-clip)">
      {/* Pure CAD black canvas inside beam elevation drawing frame (white in printLight) */}
      <rect
        data-cad-bg="true"
        x={innerInset + 1}
        y={innerInset + 1}
        width={1400 - innerInset * 2 - 2}
        height={850 - innerInset}
        fill={elevColors.bg}
      />

      {layout.rows.map((rowLayout, rIdx) => {
        const { row, beamTopY, maxBeamPxH, minBeamPxH, stubPx, joints, spans: spanGeom } = rowLayout;
        const nSpans = spanGeom.length;
        const leftCol = joints[0];
        const rightCol = joints[nSpans];
        const rowLeftContinues = Boolean(row.leftContinues ?? row.spans[0]?.leftContinues);
        const rowRightContinues = Boolean(row.rightContinues ?? row.spans[nSpans - 1]?.rightContinues);
        const contStubPx = Math.max(10, Math.min(16, Math.min(leftCol.w, rightCol.w) * 0.28));
        const leftContX = leftCol.x - contStubPx;
        const rightContX = rightCol.x + rightCol.w + contStubPx;

        // Vertical rebar tracks inside beam depth
        const barCoverPx = Math.max(4.5, Math.min(7.5, minBeamPxH * 0.11));
        const layerGapPx = Math.max(3.5, Math.min(5.0, minBeamPxH * 0.085));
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
        const sLeft = leftColGeom.sLo;
        const sRight = rightColGeom.sLo;
        const lenLeft = Math.hypot(sLeft, 1);
        const lenRight = Math.hypot(sRight, 1);
        const colLeftOuterX = (y: number) => leftColGeom.botL + (y - leftColGeom.jointBotY) * sLeft;
        const colRightOuterX = (y: number) => rightColGeom.botR + (y - rightColGeom.jointBotY) * sRight;

        // Exterior hook positions & slanted anchorage helpers (parallel to slanted column outer face)
        const hookInsetL = Math.max(4.5, Math.min(9, leftCol.w * 0.16));
        const hookInsetR = Math.max(4.5, Math.min(9, rightCol.w * 0.16));
        const layerStepL = Math.max(3.4, Math.min(4.8, leftCol.w * 0.105));
        const layerStepR = Math.max(3.4, Math.min(4.8, rightCol.w * 0.105));
        // When column is slanted, offset top hooks one slot inward from bottom hook so all 3 slanted legs read cleanly
        const topInsetL1 = Math.abs(sLeft) > 0.01 ? hookInsetL + 2.8 : hookInsetL;
        const topInsetL2 = topInsetL1 + layerStepL;
        const botInsetL1 = hookInsetL;
        const botInsetL2 = botInsetL1 + layerStepL;
        const topInsetR1 = Math.abs(sRight) > 0.01 ? hookInsetR + 2.8 : hookInsetR;
        const topInsetR2 = topInsetR1 + layerStepR;
        const botInsetR1 = hookInsetR;
        const botInsetR2 = botInsetR1 + layerStepR;

        const hookDrop1 = Math.min(minBeamPxH * 0.46, 21);
        const hookDrop2 = Math.max(10, hookDrop1 - 3.5);
        const botHookRise1 = Math.min(minBeamPxH * 0.44, 19);
        const botHookRise2 = Math.max(9, botHookRise1 - 3.5);

        const buildLeftTopHookStart = (yBar: number, inset: number, dropY: number, r = 3.0): string => {
          const cx = colLeftOuterX(yBar) + inset * lenLeft;
          const tx = cx + dropY * sLeft;
          const ty = yBar + dropY;
          const p1x = cx + (r * sLeft) / lenLeft;
          const p1y = yBar + r / lenLeft;
          return `M ${tx} ${ty} L ${p1x} ${p1y} Q ${cx} ${yBar} ${cx + r} ${yBar}`;
        };
        const buildRightTopHookEnd = (yBar: number, inset: number, dropY: number, r = 3.0): string => {
          const cx = colRightOuterX(yBar) - inset * lenRight;
          const tx = cx + dropY * sRight;
          const ty = yBar + dropY;
          const p2x = cx + (r * sRight) / lenRight;
          const p2y = yBar + r / lenRight;
          return `L ${cx - r} ${yBar} Q ${cx} ${yBar} ${p2x} ${p2y} L ${tx} ${ty}`;
        };
        const buildLeftBotHookStart = (yBar: number, inset: number, riseY: number, r = 3.0): string => {
          const cx = colLeftOuterX(yBar) + inset * lenLeft;
          const tx = cx - riseY * sLeft;
          const ty = yBar - riseY;
          const p1x = cx - (r * sLeft) / lenLeft;
          const p1y = yBar - r / lenLeft;
          return `M ${tx} ${ty} L ${p1x} ${p1y} Q ${cx} ${yBar} ${cx + r} ${yBar}`;
        };
        const buildRightBotHookEnd = (yBar: number, inset: number, riseY: number, r = 3.0): string => {
          const cx = colRightOuterX(yBar) - inset * lenRight;
          const tx = cx - riseY * sRight;
          const ty = yBar - riseY;
          const p2x = cx - (r * sRight) / lenRight;
          const p2y = yBar - r / lenRight;
          return `L ${cx - r} ${yBar} Q ${cx} ${yBar} ${p2x} ${p2y} L ${tx} ${ty}`;
        };

        // Compute MIDAS Gen / DShop + RC05 cutoff plan per span (respecting continuing end supports)
        const cutoffPlans = computeGirderCutoffPlan(
          row.spans,
          joints.map((j) => j.hasCol),
          params,
          { leftContinues: rowLeftContinues, rightContinues: rowRightContinues }
        );
        const spanCutoffs = spanGeom.map((g, si) => {
          const plan = cutoffPlans[si];
          const topLeftCutPx = g.w * Math.min(Math.max(plan.topLeftCutCm / plan.lnCm, 0.12), 0.44);
          const topRightCutPx = g.w * Math.min(Math.max(plan.topRightCutCm / plan.lnCm, 0.12), 0.44);
          const botMidLeftCutPx =
            g.w * Math.min(Math.max(plan.botMidLeftCutFromColCm / plan.lnCm, 0.10), 0.30);
          const botMidRightCutPx =
            g.w * Math.min(Math.max(plan.botMidRightCutFromColCm / plan.lnCm, 0.10), 0.30);
          const botEndLeftCutPx =
            g.w * Math.min(Math.max(plan.botEndLeftCutCm / plan.lnCm, 0.10), 0.44);
          const botEndRightCutPx =
            g.w * Math.min(Math.max(plan.botEndRightCutCm / plan.lnCm, 0.10), 0.44);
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
          const dx = 9.5;
          const dy = 4.6;
          return (
            <path
              key={key}
              strokeWidth="1.25"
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
            {/* === 1. YELLOW COLUMNS WITH ZIGZAG BREAK LINES (True slanted geometry when column is inclined) === */}
            {layers.conc && (
              <g stroke={elevColors.col} fill="none" strokeWidth="1.25">
                {joints.map((jg, ci) => {
                  if (!jg.hasCol) return null;
                  const isFirst = ci === 0;
                  const isLast = ci === nSpans;
                  const cg = getJointColGeom(ci);

                  return (
                    <g key={`col-${rIdx}-${ci}`}>
                      {/* Upper column stub (omitted on Roof / top story; slanted when upper column leans) */}
                      {!row.isTopStory && (
                        <>
                          <line x1={cg.upStubL} y1={cg.upperY} x2={cg.topL} y2={beamTopY} />
                          <line x1={cg.upStubR} y1={cg.upperY} x2={cg.topR} y2={beamTopY} />
                          <CadZigzagBreakH x1={cg.upStubL} x2={cg.upStubR} y={cg.upperY} stroke={elevColors.col} />
                        </>
                      )}

                      {/* Lower column stub (always present below beam soffit; slanted when lower column leans) */}
                      <line x1={cg.botL} y1={cg.jointBotY} x2={cg.loStubL} y2={cg.lowerY} />
                      <line x1={cg.botR} y1={cg.jointBotY} x2={cg.loStubR} y2={cg.lowerY} />
                      <CadZigzagBreakH x1={cg.loStubL} x2={cg.loStubR} y={cg.lowerY} stroke={elevColors.col} />

                      {/* Continuous outer column face ONLY on true exterior (non-continuing) end columns */}
                      {isFirst && !rowLeftContinues && (
                        <line x1={cg.topL} y1={beamTopY} x2={cg.botL} y2={cg.jointBotY} />
                      )}
                      {isLast && !rowRightContinues && (
                        <line x1={cg.topR} y1={beamTopY} x2={cg.botR} y2={cg.jointBotY} />
                      )}
                    </g>
                  );
                })}
              </g>
            )}

            {/* === 2. MAGENTA BEAM TOP & BOTTOM CONCRETE OUTLINES + CONTINUING BREAK LINES === */}
            {layers.conc && (
              <g stroke={elevColors.beam} fill="none" strokeWidth="1.3">
                {/* Roof top edge runs unbroken across all columns (meeting slanted outer faces cleanly) */}
                {row.isTopStory ? (
                  <line
                    x1={rowLeftContinues ? leftContX : leftColGeom.topL}
                    y1={beamTopY}
                    x2={rowRightContinues ? rightContX : rightColGeom.topR}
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
                  strokeWidth="1.35"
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
                    strokeWidth="1.25"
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
                          strokeWidth="1.25"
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
                          strokeWidth="1.25"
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
                          strokeWidth="1.25"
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
                            strokeWidth="1.25"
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
                            strokeWidth="1.25"
                            d={`M ${xL} ${yTop2} L ${xAnchor - 2} ${yTop2} Q ${xAnchor} ${yTop2} ${xAnchor} ${yTop2 + 2} L ${xAnchor} ${yTop2 + hookDrop2 * 0.75}`}
                          />
                        );
                      }
                      const xAnchor = col.x + colInset;
                      const xR = curCut.plan.hasLeftTopCut ? g.x + curCut.topLeftCutPx : g.x;
                      return (
                        <path
                          key={`tl2-intR-${rIdx}-${si}`}
                          strokeWidth="1.25"
                          d={`M ${xAnchor} ${yTop2 + hookDrop2 * 0.75} L ${xAnchor} ${yTop2 + 2} Q ${xAnchor} ${yTop2} ${xAnchor + 2} ${yTop2} L ${xR} ${yTop2}`}
                        />
                      );
                    })}
                  </>
                )}

                {/* Bottom Layer 1 Continuous Bar (parallel slanted/90° upward hooks at exterior ends) */}
                <path
                  strokeWidth="1.35"
                  d={`${
                    rowLeftContinues
                      ? `M ${leftContX} ${yBot1Base}`
                      : buildLeftBotHookStart(yBot1Base, botInsetL1, botHookRise1, 3.0)
                  } ${
                    rowRightContinues
                      ? `L ${rightContX} ${yBot1Base}`
                      : buildRightBotHookEnd(yBot1Base, botInsetR1, botHookRise1, 3.0)
                  }`}
                />

                {/* Smooth curved cutoff hooks on Bottom Layer 1 (yBot1) for both End>Mid (e.g. 3-D25 vs 3-D22) and Mid>End */}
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
                    strokeWidth="1.25"
                    d={`${
                      rowLeftContinues
                        ? `M ${leftContX} ${yBot2Base}`
                        : buildLeftBotHookStart(yBot2Base, botInsetL2, botHookRise2, 2.5)
                    } ${
                      rowRightContinues
                        ? `L ${rightContX} ${yBot2Base}`
                        : buildRightBotHookEnd(yBot2Base, botInsetR2, botHookRise2, 2.5)
                    }`}
                  />
                ) : (
                  spanGeom.map((g, si) => {
                    const cut = spanCutoffs[si];
                    const { plan } = cut;
                    const yB1 = beamTopY + g.hPx - barCoverPx;
                    const yB2 = yB1 - layerGapPx;
                    const spanHasFullBotL2 =
                      (plan.leftHasBotL2 && plan.midHasBotLayer2 && plan.rightHasBotL2) ||
                      (plan.botEndMergedAcrossSpan && (plan.leftHasBotL2 || plan.rightHasBotL2));

                    return (
                      <g key={`bl2-${rIdx}-${si}`}>
                        {spanHasFullBotL2 ? (
                          <path
                            strokeWidth="1.25"
                            d={`${
                              si === 0 && !rowLeftContinues
                                ? buildLeftBotHookStart(yB2, botInsetL2, botHookRise2, 2.5)
                                : `M ${si === 0 ? leftContX : g.x} ${yB2}`
                            } ${
                              si === nSpans - 1 && !rowRightContinues
                                ? buildRightBotHookEnd(yB2, botInsetR2, botHookRise2, 2.5)
                                : `L ${si === nSpans - 1 ? rightContX : g.x + g.w} ${yB2}`
                            }`}
                          />
                        ) : (
                          <>
                            {/* Midspan physical Layer 2 bottom bar (when mid has L2 > 0) */}
                            {plan.midHasBotLayer2 && (() => {
                              const xStart =
                                !plan.leftHasBotL2 && plan.hasLeftBotMidCut
                                  ? g.x + cut.botMidLeftCutPx
                                  : si === 0
                                    ? rowLeftContinues
                                      ? leftContX
                                      : colLeftOuterX(yB2) + botInsetL2 * lenLeft
                                    : g.x;
                              const xEnd =
                                !plan.rightHasBotL2 && plan.hasRightBotMidCut
                                  ? g.x + g.w - cut.botMidRightCutPx
                                  : si === nSpans - 1
                                    ? rowRightContinues
                                      ? rightContX
                                      : colRightOuterX(yB2) - botInsetR2 * lenRight
                                    : g.x + g.w;
                              const hookL = !plan.hasLeftBotMidCut && plan.leftHasBotL2 && si === 0 && !rowLeftContinues;
                              const hookR = !plan.hasRightBotMidCut && plan.rightHasBotL2 && si === nSpans - 1 && !rowRightContinues;
                              return (
                                <path
                                  strokeWidth="1.25"
                                  d={`${
                                    hookL
                                      ? buildLeftBotHookStart(yB2, botInsetL2, botHookRise2, 2.2)
                                      : `M ${xStart} ${yB2}`
                                  } ${
                                    hookR
                                      ? buildRightBotHookEnd(yB2, botInsetR2, botHookRise2, 2.2)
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
                                  strokeWidth="1.25"
                                  d={`${
                                    si === 0 && !rowLeftContinues
                                      ? buildLeftBotHookStart(yB2, botInsetL2, botHookRise2, 2.2)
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
                                  strokeWidth="1.25"
                                  d={`M ${cutX} ${yB2} ${
                                    si === nSpans - 1 && !rowRightContinues
                                      ? buildRightBotHookEnd(yB2, botInsetR2, botHookRise2, 2.2)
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

                const dimFs = g.w < 170 ? 8.8 : 10.5;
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
                const yTopDim = beamTopY - (maxTopRows >= 2 ? 42 : 30);
                const yTopExtBot = yTopDim + 10;
                const yTopExtTop = yTopDim;

                const beamBotY = beamTopY + g.hPx;
                const yBotDim = beamBotY + (maxBotRows >= 2 ? 44 : 33);
                const yBotExtTop = yBotDim - 11;
                const yBotExtBot = yBotDim;

                const renderTopCutDim = (xa: number, xb: number, valCm: number, key: string) => {
                  const midX = (xa + xb) / 2;
                  return (
                    <g key={key}>
                      <line x1={xa} y1={yTopExtBot} x2={xa} y2={yTopExtTop} stroke={elevColors.stirrup} strokeWidth="0.9" />
                      <line x1={xb} y1={yTopExtBot} x2={xb} y2={yTopExtTop} stroke={elevColors.stirrup} strokeWidth="0.9" />
                      <line x1={xa} y1={yTopDim} x2={xb} y2={yTopDim} stroke={elevColors.stirrup} strokeWidth="0.95" />
                      <circle cx={xa} cy={yTopDim} r={1.85} fill={elevColors.stirrup} />
                      <circle cx={xb} cy={yTopDim} r={1.85} fill={elevColors.stirrup} />
                      <text
                        x={midX}
                        y={yTopDim - 3.5}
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
                      <line x1={xa} y1={yBotExtTop} x2={xa} y2={yBotExtBot} stroke={elevColors.stirrup} strokeWidth="0.9" />
                      <line x1={xb} y1={yBotExtTop} x2={xb} y2={yBotExtBot} stroke={elevColors.stirrup} strokeWidth="0.9" />
                      <line x1={xa} y1={yBotDim} x2={xb} y2={yBotDim} stroke={elevColors.stirrup} strokeWidth="0.95" />
                      <circle cx={xa} cy={yBotDim} r={1.85} fill={elevColors.stirrup} />
                      <circle cx={xb} cy={yBotDim} r={1.85} fill={elevColors.stirrup} />
                      <text
                        x={midX}
                        y={yBotDim - 3.5}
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
                const x0 = g.x + 1.5;
                const x1 = g.x + g.endPx;
                const x2 = g.x + g.w - g.endPx;
                const x3 = g.x + g.w - 1.5;
                const yDivTop = yTop1;
                const yDivBot = beamTopY + g.hPx - barCoverPx;
                const yMid = (yDivTop + yDivBot) / 2;

                const dMetric = g.span.stirrupBar.metricName;
                const sLeft = Math.max(1, g.span.stirrupSpacingLeftCm ?? g.span.stirrupSpacingEndCm);
                const sRight = Math.max(1, g.span.stirrupSpacingRightCm ?? g.span.stirrupSpacingEndCm);
                const sMid = Math.max(1, g.span.stirrupSpacingMidCm);
                const nLeft = Math.max(1, Math.ceil(Math.max(0, g.endCm - 5) / sLeft) + 1);
                const nRight = Math.max(1, Math.ceil(Math.max(0, g.endCm - 5) / sRight) + 1);

                const zones: Array<{ xa: number; xb: number; label: string }> = [
                  { xa: x0, xb: x1, label: `${nLeft}-${dMetric}@${sLeft}` },
                  { xa: x1, xb: x2, label: `${dMetric}@${sMid}` },
                  { xa: x2, xb: x3, label: `${nRight}-${dMetric}@${sRight}` },
                ];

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
                        strokeWidth="1.05"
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
                        strokeWidth="0.95"
                      />
                    )}

                    {/* 4 filled green dots at vertical divider intersections */}
                    {dividerXs.map((dx, di) => (
                      <circle
                        key={`d-${di}`}
                        cx={dx}
                        cy={yMid}
                        r={2.1}
                        fill={elevColors.stirrup}
                        stroke="none"
                      />
                    ))}

                    {/* Centered inline green stirrup text with crisp background mask */}
                    {layers.text &&
                      zones.map((z, zi) => {
                        const zw = z.xb - z.xa;
                        if (zw < 18) return null;
                        const idealFs = Math.min(12, Math.max(7.5, (zw - 10) / (z.label.length * 0.6)));
                        const maskW = Math.min(zw - 8, z.label.length * idealFs * 0.56 + 6);
                        const cx = (z.xa + z.xb) / 2;
                        return (
                          <g key={`zl-${zi}`}>
                            {maskW > 6 && (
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

                const flagFs = g.w < 170 ? 9.0 : g.w < 240 ? 10.8 : 12.2;
                const compactEndFs = g.w < 175 ? 8.5 : Math.min(flagFs, 11);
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
                const titleText = `${g.span.story} ${g.span.label} (${g.span.b}x${g.span.h})`;
                const titleFs = g.w < 150 ? 11.5 : g.w < 220 ? 14 : 16.5;
                const titleCx = g.x + g.w / 2;
                const titleExtraOffset = anyBottomCutDim ? 14 : 0;
                const titleY =
                  beamTopY +
                  maxBeamPxH +
                  stubPx +
                  (rowLayout.row.spans.length > 0 ? 38 : 34) +
                  titleExtraOffset;
                const approxTitleW = Math.min(g.w * 0.94, titleText.length * titleFs * 0.54 + 10);

                const leftFlagX = g.x + Math.max(10, Math.min(g.endPx * 0.22, g.w * 0.06));
                const midFlagX = g.x + g.w * 0.46;
                const rightFlagX = g.x + g.w - Math.max(10, Math.min(g.endPx * 0.22, g.w * 0.06));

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
                      y1={titleY + 4}
                      x2={titleCx + approxTitleW / 2}
                      y2={titleY + 4}
                      stroke={elevColors.title}
                      strokeWidth={g.isSelected ? '1.6' : '1.15'}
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

const Rc05ColumnContent: React.FC<{
  design: ColumnRebarDesignResult;
  params: ConcreteDesignParams;
  pal: Palette;
  layers: Rc05LayerVisibility;
  pxPerCm: number;
  scaleLabel: string;
}> = ({ design, params, pal, layers, pxPerCm, scaleLabel }) => {
  // Balanced Column Elevation on Left (x: innerInset..1015) and Cross-Section on Right (x: 1015..1382)
  const H = design.lengthCm;
  const safeH = Math.max(H, 100);
  const safeB = Math.max(design.b, 30);
  const targetElevH = Math.min(480, Math.max(330, H * pxPerCm));
  const elevScaleY = targetElevH / safeH;
  const elevScaleX = Math.min(Math.max(elevScaleY, 84 / safeB), 175 / safeB);
  const elevW = design.b * elevScaleX;
  const elevH = H * elevScaleY;
  const elevX = Math.round(420 - elevW / 2);
  const elevY = Math.round(415 - elevH / 2);
  const jointH = Math.max(26, Math.min(54, 50 * elevScaleY));
  const jointExt = Math.max(34, Math.min(72, 65 * elevScaleX));
  const loPx = Math.min(elevH * 0.45, design.loCm * elevScaleY);
  const lapTopY = elevY + elevH * 0.38;
  const lapBotY = elevY + elevH * 0.62;

  const uniqueXs = Array.from(new Set(design.barCoords.map((c) => Number(c.x.toFixed(1)))));
  const firstHoopPx = Math.max(3, 5 * elevScaleY);
  const sEndPx = Math.max(4, design.stirrupSpacingEndCm * elevScaleY);
  const sMidPx = Math.max(6.5, design.stirrupSpacingMidCm * elevScaleY);

  const hoopYs: number[] = [];
  for (let y = firstHoopPx; y <= loPx; y += sEndPx) hoopYs.push(y);
  for (let y = loPx + sMidPx; y < elevH - loPx; y += sMidPx) hoopYs.push(y);
  for (let y = elevH - loPx; y <= elevH - firstHoopPx; y += sEndPx) hoopYs.push(y);

  // Right Panel Column Cross-Section geometry (balanced auto-fit so section is crisp and legible)
  const secScale = Math.min(
    200 / Math.max(design.b, 30),
    210 / Math.max(design.h, 30),
    Math.max(pxPerCm, 145 / Math.max(design.b, design.h, 30))
  );
  const drawW = design.b * secScale;
  const drawH = design.h * secScale;
  const secOx = 1205 - drawW / 2;
  const secOy = Math.max(82, Math.round(290 - drawH / 2));
  const inset = (params.cover + design.stirrupBar.db / 2) * secScale;
  const barR = Math.max(2.6, (design.mainBar.db / 2) * secScale);
  const colCoverPx = Math.max(4, (params.cover + design.stirrupBar.db / 2) * elevScaleX);

  return (
    <g>
      <g clipPath="url(#rc05-left-clip)">
        <g>
      {/* === 1. COLUMN ELEVATION (LEFT) === */}
      {layers.conc && (
        <g>
          {/* Top & Bottom Beam-Column Joint stubs */}
          <rect x={elevX - jointExt} y={elevY - jointH} width={elevW + jointExt * 2} height={jointH} fill={pal.concFill} stroke={pal.conc} strokeWidth="1.3" />
          <BreakLineV x={elevX - jointExt} y1={elevY - jointH} y2={elevY} stroke={pal.conc} />
          <BreakLineV x={elevX + elevW + jointExt} y1={elevY - jointH} y2={elevY} stroke={pal.conc} />

          <rect x={elevX - jointExt} y={elevY + elevH} width={elevW + jointExt * 2} height={jointH} fill={pal.concFill} stroke={pal.conc} strokeWidth="1.3" />
          <BreakLineV x={elevX - jointExt} y1={elevY + elevH} y2={elevY + elevH + jointH} stroke={pal.conc} />
          <BreakLineV x={elevX + elevW + jointExt} y1={elevY + elevH} y2={elevY + elevH + jointH} stroke={pal.conc} />

          {/* Column Shaft */}
          <rect x={elevX} y={elevY} width={elevW} height={elevH} fill={pal.concFill} stroke={pal.conc} strokeWidth="1.4" />
        </g>
      )}

      {/* Column Hoops */}
      {layers.stirrup && (
        <g stroke={pal.stirrup} strokeWidth="0.85">
          {hoopYs.map((hy, i) => (
            <line key={i} x1={elevX + colCoverPx} y1={elevY + hy} x2={elevX + elevW - colCoverPx} y2={elevY + hy} />
          ))}
          {/* Joint hoops */}
          <line x1={elevX + colCoverPx} y1={elevY - jointH * 0.35} x2={elevX + elevW - colCoverPx} y2={elevY - jointH * 0.35} />
          <line x1={elevX + colCoverPx} y1={elevY - jointH * 0.7} x2={elevX + elevW - colCoverPx} y2={elevY - jointH * 0.7} />
        </g>
      )}

      {/* Vertical Main Bars + Mid-height Lap Splice */}
      {layers.rebar && (
        <g stroke={pal.rebar} strokeWidth="1.65">
          {uniqueXs.map((bx, i) => {
            const px = elevX + bx * elevScaleX;
            return (
              <g key={i}>
                <line x1={px} y1={elevY - jointH * 0.9} x2={px} y2={elevY + elevH + jointH * 0.9} />
                {/* Lap splice offset bar in middle 1/2 H */}
                <line x1={px + Math.max(2.5, 2.8 * elevScaleX)} y1={lapTopY} x2={px + Math.max(2.5, 2.8 * elevScaleX)} y2={lapBotY} strokeWidth="1.15" />
              </g>
            );
          })}
        </g>
      )}

      {/* Elevation Dimensions */}
      <DimV
        y1={elevY}
        y2={elevY + loPx}
        xDim={elevX + elevW + 46}
        xExtStart={elevX + elevW + 4}
        label={`圍束區 lo=${design.loCm}cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm`}
        labelLeft={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={elevY + loPx}
        y2={elevY + elevH - loPx}
        xDim={elevX + elevW + 46}
        xExtStart={elevX + elevW + 4}
        label={`中央非圍束區 (${design.stirrupBar.size}@${design.stirrupSpacingMidCm}cm)`}
        subLabel="主筋搭接範圍 (柱中央 1/2 淨高內)"
        labelLeft={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={elevY + elevH - loPx}
        y2={elevY + elevH}
        xDim={elevX + elevW + 46}
        xExtStart={elevX + elevW + 4}
        label={`圍束區 lo=${design.loCm}cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm`}
        labelLeft={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimV
        y1={elevY}
        y2={elevY + elevH}
        xDim={elevX - jointExt - 36}
        xExtStart={elevX - jointExt - 6}
        label={`柱淨高 H=${H}cm`}
        labelLeft={true}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={elevX}
        x2={elevX + elevW}
        yDim={elevY - jointH - 22}
        yExtStart={elevY - jointH - 4}
        label={`柱寬 b = ${design.b} cm`}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Section Cut Symbol A-A horizontally across column */}
      {layers.symbol && (
        <g stroke={pal.symbol} fill="none">
          <line
            x1={elevX - 40}
            y1={elevY + loPx * 0.6}
            x2={elevX + elevW + 34}
            y2={elevY + loPx * 0.6}
            strokeWidth="1.4"
            strokeDasharray="6 3 2 3"
          />
          <circle cx={elevX - 58} cy={elevY + loPx * 0.6} r={15} strokeWidth="1.5" fill={pal.bg} />
          <line x1={elevX - 73} y1={elevY + loPx * 0.6} x2={elevX - 43} y2={elevY + loPx * 0.6} strokeWidth="1.15" />
          <text
            x={elevX - 58}
            y={elevY + loPx * 0.6 - 3.5}
            textAnchor="middle"
            fill={pal.symbol}
            stroke="none"
            fontSize="12"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            A
          </text>
          <text
            x={elevX - 58}
            y={elevY + loPx * 0.6 + 10.5}
            textAnchor="middle"
            fill={pal.symbol}
            stroke="none"
            fontSize="8.5"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            SEC
          </text>
        </g>
      )}

      {/* Column Panel Subtitle */}
      {layers.text && (
        <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif">
          <text x="516" y="812" textAnchor="middle" fill={pal.textSub} fontSize="15" fontWeight="700">
            柱鋼筋配置詳圖 · {design.label} ({design.sectionLabel} · {scaleLabel})
          </text>
        </g>
      )}
        </g>
      </g>

      {/* === 2. RIGHT PANEL: LARGE COLUMN CROSS-SECTION 剖面 A === */}
      <g clipPath="url(#rc05-right-clip)">
        <g>
        {layers.conc && (
          <rect
            x={secOx}
            y={secOy}
            width={drawW}
            height={drawH}
            fill={pal.concFill}
            stroke={pal.conc}
            strokeWidth="1.35"
          />
        )}
        {layers.stirrup && (
          <g stroke={pal.stirrup} strokeWidth="1.15" fill="none">
            <rect
              x={secOx + inset}
              y={secOy + inset}
              width={Math.max(6, drawW - inset * 2)}
              height={Math.max(6, drawH - inset * 2)}
              rx="5"
            />
            {/* 135-deg seismic hook */}
            <line
              x1={secOx + drawW - inset}
              y1={secOy + inset}
              x2={secOx + drawW - inset - 15}
              y2={secOy + inset + 15}
            />
            <line
              x1={secOx + drawW - inset - 3}
              y1={secOy + inset + 2}
              x2={secOx + drawW - inset - 17}
              y2={secOy + inset + 12}
            />
            {design.legsX >= 3 && (
              <line
                x1={secOx + inset}
                y1={secOy + drawH / 2}
                x2={secOx + drawW - inset}
                y2={secOy + drawH / 2}
              />
            )}
            {design.legsY >= 3 && (
              <line
                x1={secOx + drawW / 2}
                y1={secOy + inset}
                x2={secOx + drawW / 2}
                y2={secOy + drawH - inset}
              />
            )}
          </g>
        )}
        {layers.rebar && (
          <g fill={pal.rebar} stroke={pal.bg} strokeWidth="0.85">
            {design.barCoords.map((pt, i) => (
              <circle
                key={i}
                cx={secOx + pt.x * secScale}
                cy={secOy + (design.h - pt.y) * secScale}
                r={barR}
              />
            ))}
          </g>
        )}
        <DimH
          x1={secOx}
          x2={secOx + drawW}
          yDim={secOy + drawH + 24}
          yExtStart={secOy + drawH + 4}
          label={`b = ${design.b} cm`}
          labelAbove={false}
          pal={pal}
          showDim={layers.dim}
          showText={layers.text}
        />
        <DimV
          y1={secOy}
          y2={secOy + drawH}
          xDim={secOx - 24}
          xExtStart={secOx - 4}
          label={`h = ${design.h}`}
          labelLeft={true}
          pal={pal}
          showDim={layers.dim}
          showText={layers.text}
        />
        {layers.symbol && (
          <SectionTitleBubble
            x={1114}
            y={secOy + drawH + 80}
            title="剖面 A (柱斷面)"
            tag="A"
            scaleText={scaleLabel}
            pal={pal}
          />
        )}
        {layers.text && (
          <g fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace" fontSize="12" fill={pal.text}>
            <text x="1205" y={secOy + drawH + 124} textAnchor="middle" fill={pal.rebar} fontSize="12.5" fontWeight="700">
              主筋：{design.totalBars}-{design.mainBar.size} (Ast = {design.astProvided} cm²)
            </text>
            <text x="1205" y={secOy + drawH + 148} textAnchor="middle" fill={pal.textSub}>
              圍束箍筋：{design.stirrupBar.size}@{design.stirrupSpacingEndCm}cm ({design.legsX}×{design.legsY} 肢)
            </text>
            <text x="1205" y={secOy + drawH + 172} textAnchor="middle" fill={pal.textSub}>
              中央箍筋：{design.stirrupBar.size}@{design.stirrupSpacingMidCm}cm
            </text>
            <text x="1205" y={secOy + drawH + 200} textAnchor="middle" fill={pal.text} fontWeight="600">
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
  stackedElevationRows?: BeamElevationRowData[]
): Rc05SnapPoint[] {
  const pts: Rc05SnapPoint[] = [];
  const pxPerCm = getPxPerCm(sheetSize, drawingScale);
  const frameSpec = RC05_SHEET_FRAMES[sheetSize];
  const borderInset = Math.round((frameSpec.marginMm / frameSpec.widthMm) * 1400);
  const innerInset = borderInset + 8;
  const availElevW = Math.max(1080, 1400 - innerInset * 2 - 80);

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
          for (const cx of BEAM_SECTION_COL_XS) {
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
              continuousJointWidthsCm,
              storyOrder
            );
      const layout = computeBeamElevationLayout(
        design,
        resolvedRows,
        availElevW,
        innerInset,
        pxPerCm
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
    const H = design.lengthCm;
    const safeH = Math.max(H, 100);
    const safeB = Math.max(design.b, 30);
    const targetElevH = Math.min(480, Math.max(330, H * pxPerCm));
    const elevScaleY = targetElevH / safeH;
    const elevScaleX = Math.min(Math.max(elevScaleY, 84 / safeB), 175 / safeB);
    const elevW = design.b * elevScaleX;
    const elevH = H * elevScaleY;
    const elevX = Math.round(420 - elevW / 2);
    const elevY = Math.round(415 - elevH / 2);
    const loPx = Math.min(elevH * 0.45, design.loCm * elevScaleY);

    pushRectSnaps(elevX, elevY, elevW, elevH);
    for (const iy of [elevY + loPx, elevY + elevH - loPx]) {
      pts.push({ x: elevX, y: iy, kind: 'INT', label: '交點 INT' });
      pts.push({ x: elevX + elevW, y: iy, kind: 'INT', label: '交點 INT' });
    }

    const secScale = Math.min(
      200 / Math.max(design.b, 30),
      210 / Math.max(design.h, 30),
      Math.max(pxPerCm, 145 / Math.max(design.b, design.h, 30))
    );
    const drawW = design.b * secScale;
    const drawH = design.h * secScale;
    const secOx = 1205 - drawW / 2;
    const secOy = Math.max(82, Math.round(290 - drawH / 2));
    pushRectSnaps(secOx, secOy, drawW, drawH);
    pts.push({ x: 1205, y: secOy + drawH / 2, kind: 'CEN', label: '中心 CEN' });
    for (const bc of design.barCoords) {
      pts.push({
        x: secOx + bc.x * secScale,
        y: secOy + (design.h - bc.y) * secScale,
        kind: 'CEN',
        label: '鋼筋圓心 CEN',
      });
    }
  }

  return pts;
}
