import React, { useEffect, useRef } from 'react';
import {
  BeamRebarDesignResult,
  BeamZoneRebar,
  ColumnRebarDesignResult,
  ConcreteDesignParams,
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
  const top2Xs = getRowXs(zone.topLayers[1], zone.topBar.db);
  const bot1Xs = getRowXs(zone.botLayers[0], zone.botBar.db);
  const bot2Xs = getRowXs(zone.botLayers[1], zone.botBar.db);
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
            上 {zone.topCount}-{zone.topBar.size} ({zone.topProvided.toFixed(1)}cm²) · 下{' '}
            {zone.botCount}-{zone.botBar.size} ({zone.botProvided.toFixed(1)}cm²)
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
            sectionPage={activeSectionPage}
            totalBeamCount={sectionBeamsSource.length}
            sectionScopeLabel={sectionScopeLabel}
            innerInset={innerInset}
            params={params}
            beamStyle={beamStyle}
            beamViewMode={beamViewMode}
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

const Rc05BeamContent: React.FC<{
  design: BeamRebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  sectionPage: BeamSectionSheetPage | null;
  totalBeamCount: number;
  sectionScopeLabel?: string;
  innerInset: number;
  params: ConcreteDesignParams;
  beamStyle: Rc05BeamStyle;
  beamViewMode: Rc05BeamViewMode;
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
  sectionPage,
  totalBeamCount,
  sectionScopeLabel,
  innerInset,
  params,
  beamStyle,
  beamViewMode,
  pal,
  layers,
  pxPerCm,
  drawingScale,
  scaleLabel,
}) => {
  const spans =
    continuousSpans && continuousSpans.length >= 2 ? continuousSpans : [design];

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

  // === DEDICATED FULL-WIDTH BEAM LONGITUDINAL ELEVATION SHEET (梁縱斷面圖，全幅置中於 x=700) ===
  // Multi-span continuous beam layout when adjacent collinear beams exist
  // Auto-fits horizontal scale if total chain exceeds sheet printable width so continuous beams are NEVER interrupted/clipped
  const availElevW = Math.max(1080, 1400 - innerInset * 2 - 110);

  if (spans.length >= 2) {
    const nSpans = spans.length;
    const jointSupports: boolean[] = Array.from({ length: nSpans + 1 }, (_, i) => {
      if (i === 0 || i === nSpans) return true;
      return continuousJointSupports && continuousJointSupports.length === nSpans + 1
        ? Boolean(continuousJointSupports[i])
        : true;
    });

    const defaultColWidthCm = Math.max(50, Math.round((design.b * 1.25) / 5) * 5);
    const jointWidthsCm: number[] = Array.from({ length: nSpans + 1 }, (_, i) => {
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
      return defaultColWidthCm;
    });
    const colStubCm = 65;
    const totalSpanCm = spans.reduce((acc, s) => acc + Math.max(s.lengthCm, 50), 0);
    const totalColsCm = jointWidthsCm.reduce((acc, w) => acc + w, 0);
    const totalRealWidthCm = totalSpanCm + totalColsCm;
    const maxBeamCm = Math.max(...spans.map((s) => s.h), 40);

    // Compute balanced uninterrupted full-span scale (boost short chains gently; auto-fit long chains without clipping)
    const maxFitPxX = availElevW / Math.max(totalRealWidthCm, 1);
    const comfortableMinPxX = Math.min(780 / Math.max(totalRealWidthCm, 1), pxPerCm * 2.0);
    const pxPerCmX = Math.min(maxFitPxX, Math.max(pxPerCm, comfortableMinPxX));
    const maxVerticalScale = 340 / (maxBeamCm + colStubCm * 2);
    const pxPerCmY = Math.min(
      maxVerticalScale,
      Math.max(pxPerCmX, 68 / Math.max(maxBeamCm, 40))
    );
    const isAutoScaled = Math.abs(pxPerCmX - pxPerCm) > pxPerCm * 0.02;
    const effectiveScaleDenom = Math.max(1, Math.round(drawingScale * (pxPerCm / pxPerCmX)));
    const effectiveScaleLabel = isAutoScaled ? `全跨自動比例 1:${effectiveScaleDenom}` : scaleLabel;

    const jointWidthsPx = jointWidthsCm.map((wCm, i) =>
      jointSupports[i] ? Math.max(10, wCm * pxPerCmX) : 0
    );
    const colStubPx = Math.max(38, Math.min(74, colStubCm * pxPerCmY));
    const totalW =
      totalSpanCm * pxPerCmX + jointWidthsPx.reduce((acc, w) => acc + w, 0);
    const totalLeftX = 700 - totalW / 2;
    const baseBeamPxH = maxBeamCm * pxPerCmY;
    const beamTopY = Math.round(356 - baseBeamPxH / 2);

    // Precompute support & span pixel geometry using actual column widths
    const jointGeom: Array<{ x: number; w: number; wCm: number; hasCol: boolean }> = [];
    const spanGeom: Array<{
      span: BeamRebarDesignResult;
      x: number;
      w: number;
      hPx: number;
      endCm: number;
      midCm: number;
      endPx: number;
      isSelected: boolean;
    }> = [];

    let cursorX = totalLeftX;
    for (let i = 0; i < nSpans; i++) {
      const hasCol = jointSupports[i];
      const jw = jointWidthsPx[i];
      jointGeom.push({ x: cursorX, w: jw, wCm: jointWidthsCm[i], hasCol });
      cursorX += jw;

      const sp = spans[i];
      const spLen = Math.max(sp.lengthCm, 50);
      const spW = spLen * pxPerCmX;
      const hPx = sp.h * pxPerCmY;
      const endCm = Math.min(sp.endZoneLengthCm, Math.floor(spLen * 0.45));
      const midCm = Math.max(0, sp.lengthCm - endCm * 2);
      spanGeom.push({
        span: sp,
        x: cursorX,
        w: spW,
        hPx,
        endCm,
        midCm,
        endPx: Math.min(spW * 0.45, endCm * pxPerCmX),
        isSelected: sp.frameId === design.frameId,
      });
      cursorX += spW;
    }
    // Right-most exterior support
    jointGeom.push({
      x: cursorX,
      w: jointWidthsPx[nSpans],
      wCm: jointWidthsCm[nSpans],
      hasCol: true,
    });

    const leftCol = jointGeom[0];
    const rightCol = jointGeom[nSpans];
    const coverPx = Math.max(4, (params.cover + design.stirrupBar.db) * pxPerCmY);
    const hookSetbackPxLeft = Math.min(leftCol.w * 0.35, Math.max(4, 7 * pxPerCmX));
    const hookSetbackPxRight = Math.min(rightCol.w * 0.35, Math.max(4, 7 * pxPerCmX));
    const hookXLeft = leftCol.x + hookSetbackPxLeft;
    const hookXRight = rightCol.x + rightCol.w - hookSetbackPxRight;
    const yTopMain = beamTopY + coverPx;
    const yTopExtra = yTopMain + Math.max(3.5, 6 * pxPerCmY);
    const minBotH = Math.min(...spanGeom.map((g) => g.hPx));
    const yBotMain = beamTopY + minBotH - coverPx;
    const hookDropPx = Math.min(minBotH * 0.65, Math.max(16, 36 * pxPerCmY));
    const dbMain = Math.max(design.zones.left.topBar.db, design.zones.mid.botBar.db);
    const ldhCm = Math.max(20, Math.round((0.075 * params.fy * dbMain) / Math.sqrt(params.fc)));
    const chainTitle = spans.map((s) => s.label).join(' — ');

    // Build continuous bottom soffit path across all spans & interior joints so the beam reads as one unbroken element
    const beamStartX = leftCol.x + leftCol.w;
    const beamEndX = rightCol.x;
    const soffitPoints: string[] = [];
    for (let i = 0; i < nSpans; i++) {
      const g = spanGeom[i];
      const yBot = beamTopY + g.hPx;
      if (i === 0) {
        soffitPoints.push(`M ${beamStartX} ${yBot}`);
      } else {
        soffitPoints.push(`L ${g.x} ${yBot}`);
      }
      soffitPoints.push(`L ${g.x + g.w} ${yBot}`);
      if (i < nSpans - 1) {
        const nextG = spanGeom[i + 1];
        const nextYBot = beamTopY + nextG.hPx;
        if (Math.abs(nextYBot - yBot) > 0.5) {
          soffitPoints.push(`L ${g.x + g.w} ${nextYBot}`);
        }
      }
    }
    const soffitPathD = soffitPoints.join(' ');

    return (
      <g>
        <g clipPath="url(#rc05-full-clip)">
          <g>
            {/* 1. Continuous Unbroken Concrete Beam & Support Columns (columns stop cleanly at top/soffit of beam) */}
            {layers.conc && (
              <g>
                {/* Continuous beam concrete fill across all spans & interior joints */}
                {spanGeom.map((g, si) => (
                  <rect
                    key={`sp-fill-${si}`}
                    x={g.x}
                    y={beamTopY}
                    width={g.w}
                    height={g.hPx}
                    fill={g.isSelected ? 'rgba(56, 189, 248, 0.09)' : pal.concFill}
                    stroke="none"
                  />
                ))}

                {/* Support Columns (exterior + interior column joints only; non-column interior nodes have NO column) */}
                {jointGeom.map((jg, ci) => {
                  if (!jg.hasCol) return null;
                  const cx = jg.x;
                  const cw = jg.w;
                  const topY = beamTopY - colStubPx;
                  const botY = beamTopY + baseBeamPxH + colStubPx;
                  const isFirst = ci === 0;
                  const isLast = ci === nSpans;
                  const leftH = ci > 0 ? spanGeom[ci - 1].hPx : spanGeom[0].hPx;
                  const rightH = ci < nSpans ? spanGeom[ci].hPx : spanGeom[nSpans - 1].hPx;
                  const jointBotY = beamTopY + Math.max(leftH, rightH);

                  return (
                    <g key={`col-${ci}`}>
                      {/* Column concrete fill (full height including beam-column joint core) */}
                      <rect
                        x={cx}
                        y={topY}
                        width={cw}
                        height={botY - topY}
                        fill={pal.concFill}
                        stroke="none"
                      />
                      {/* Upper column stub outline (stops at beamTopY so beam top flows unbroken) */}
                      <path
                        d={`M ${cx} ${beamTopY} L ${cx} ${topY} L ${cx + cw} ${topY} L ${cx + cw} ${beamTopY}`}
                        fill="none"
                        stroke={pal.conc}
                        strokeWidth="1.3"
                      />
                      {/* Lower column stub outline (starts at beam soffit so beam bottom flows unbroken) */}
                      <path
                        d={`M ${cx} ${jointBotY} L ${cx} ${botY} L ${cx + cw} ${botY} L ${cx + cw} ${jointBotY}`}
                        fill="none"
                        stroke={pal.conc}
                        strokeWidth="1.3"
                      />
                      {/* Exterior outer column vertical face stays continuous through joint */}
                      {isFirst && (
                        <line x1={cx} y1={beamTopY} x2={cx} y2={jointBotY} stroke={pal.conc} strokeWidth="1.35" />
                      )}
                      {isLast && (
                        <line
                          x1={cx + cw}
                          y1={beamTopY}
                          x2={cx + cw}
                          y2={jointBotY}
                          stroke={pal.conc}
                          strokeWidth="1.35"
                        />
                      )}
                      {/* Subtle dashed joint-face reference line inside monolithic beam-column core */}
                      {!isFirst && (
                        <line
                          x1={cx}
                          y1={beamTopY}
                          x2={cx}
                          y2={beamTopY + leftH}
                          stroke={pal.conc}
                          strokeWidth="0.65"
                          strokeDasharray="3 3"
                          strokeOpacity="0.45"
                        />
                      )}
                      {!isLast && (
                        <line
                          x1={cx + cw}
                          y1={beamTopY}
                          x2={cx + cw}
                          y2={beamTopY + rightH}
                          stroke={pal.conc}
                          strokeWidth="0.65"
                          strokeDasharray="3 3"
                          strokeOpacity="0.45"
                        />
                      )}
                      <BreakLineH x1={cx} x2={cx + cw} y={topY} stroke={pal.conc} />
                      <BreakLineH x1={cx} x2={cx + cw} y={botY} stroke={pal.conc} />
                    </g>
                  );
                })}

                {/* Unbroken Continuous Beam Top & Bottom Concrete Edges across ALL spans & interior joints */}
                <line
                  x1={beamStartX}
                  y1={beamTopY}
                  x2={beamEndX}
                  y2={beamTopY}
                  stroke={pal.conc}
                  strokeWidth="1.45"
                />
                <path d={soffitPathD} fill="none" stroke={pal.conc} strokeWidth="1.45" />

                {/* Subtle dashed framing outlines for intermediate secondary beams (小梁) crossed within a column-to-column bay */}
                {spanGeom.map((g, si) =>
                  (g.span.secondaryBeamOffsetsCm || []).map((offCm, oi) => {
                    const sbX = g.x + offCm * pxPerCmX;
                    const sbW = Math.max(10, Math.min(26, 30 * pxPerCmX));
                    const sbH = Math.max(24, g.hPx * 0.72);
                    return (
                      <g key={`cont-sb-${si}-${oi}`}>
                        <rect
                          x={sbX - sbW / 2}
                          y={beamTopY}
                          width={sbW}
                          height={sbH}
                          fill="none"
                          stroke={pal.conc}
                          strokeWidth="0.95"
                          strokeDasharray="4 3"
                          strokeOpacity="0.72"
                        />
                        {layers.text && g.w >= 110 && (
                          <text
                            x={sbX}
                            y={beamTopY + sbH + 11}
                            textAnchor="middle"
                            fill={pal.textSub}
                            fontSize="9"
                            fontWeight="600"
                            fontFamily="'Microsoft JhengHei', sans-serif"
                          >
                            小梁
                          </text>
                        )}
                      </g>
                    );
                  })
                )}
              </g>
            )}

            {/* 2. Stirrups across every continuous span */}
            {layers.stirrup && (
              <g stroke={pal.stirrup} strokeWidth="0.75" strokeOpacity="0.88">
                {spanGeom.map((g, si) => {
                  const firstPx = Math.max(2, 5 * pxPerCmX);
                  const sEndPx = Math.max(2.8, g.span.stirrupSpacingEndCm * pxPerCmX);
                  const sMidPx = Math.max(4.8, g.span.stirrupSpacingMidCm * pxPerCmX);
                  const xs: number[] = [];
                  for (let sx = firstPx; sx <= g.endPx; sx += sEndPx) xs.push(sx);
                  for (let sx = g.endPx + sMidPx; sx < g.w - g.endPx; sx += sMidPx) xs.push(sx);
                  for (let sx = g.w - g.endPx; sx <= g.w - firstPx; sx += sEndPx) xs.push(sx);
                  return (
                    <g key={`st-${si}`}>
                      {xs.map((sx, k) => (
                        <line
                          key={k}
                          x1={g.x + sx}
                          y1={beamTopY + coverPx * 0.7}
                          x2={g.x + sx}
                          y2={beamTopY + g.hPx - coverPx * 0.7}
                        />
                      ))}
                    </g>
                  );
                })}
              </g>
            )}

            {/* 3. Continuous Main Rebars passing unbroken through all interior supports */}
            {layers.rebar && (
              <g stroke={pal.rebar} fill="none" strokeLinecap="round" strokeLinejoin="round">
                {/* Top Continuous Longitudinal Bar (hooked ONLY at left-most & right-most exterior columns) */}
                <path
                  strokeWidth="1.7"
                  d={`M ${hookXLeft} ${yTopMain + hookDropPx}
                      L ${hookXLeft} ${yTopMain + 4}
                      Q ${hookXLeft} ${yTopMain} ${hookXLeft + 4} ${yTopMain}
                      L ${hookXRight - 4} ${yTopMain}
                      Q ${hookXRight} ${yTopMain} ${hookXRight} ${yTopMain + 4}
                      L ${hookXRight} ${yTopMain + hookDropPx}`}
                />
                {/* Bottom Continuous Longitudinal Bar (unbroken across all spans & interior supports) */}
                <path
                  strokeWidth="1.7"
                  d={`M ${hookXLeft} ${yBotMain - hookDropPx}
                      L ${hookXLeft} ${yBotMain - 4}
                      Q ${hookXLeft} ${yBotMain} ${hookXLeft + 4} ${yBotMain}
                      L ${hookXRight - 4} ${yBotMain}
                      Q ${hookXRight} ${yBotMain} ${hookXRight} ${yBotMain - 4}
                      L ${hookXRight} ${yBotMain - hookDropPx}`}
                />

                {/* Exterior Left Negative Extra Bar (-As, 0.25 span) */}
                <path
                  strokeWidth="1.3"
                  d={`M ${hookXLeft + 4} ${yTopExtra + hookDropPx * 0.7}
                      L ${hookXLeft + 4} ${yTopExtra + 3}
                      Q ${hookXLeft + 4} ${yTopExtra} ${hookXLeft + 8} ${yTopExtra}
                      L ${spanGeom[0].x + spanGeom[0].w * 0.25} ${yTopExtra}`}
                />
                {/* Exterior Right Negative Extra Bar (-As, 0.25 span) */}
                <path
                  strokeWidth="1.3"
                  d={`M ${spanGeom[nSpans - 1].x + spanGeom[nSpans - 1].w * 0.75} ${yTopExtra}
                      L ${hookXRight - 8} ${yTopExtra}
                      Q ${hookXRight - 4} ${yTopExtra} ${hookXRight - 4} ${yTopExtra + 3}
                      L ${hookXRight - 4} ${yTopExtra + hookDropPx * 0.7}`}
                />

                {/* Interior Support Continuous Negative Moment Extra Bars (-As, 0.30 span left & right) */}
                {spanGeom.slice(0, -1).map((leftG, idx) => {
                  if (!jointGeom[idx + 1].hasCol) return null;
                  const rightG = spanGeom[idx + 1];
                  const xL = leftG.x + leftG.w * 0.7;
                  const xR = rightG.x + rightG.w * 0.3;
                  return (
                    <line
                      key={`int-neg-${idx}`}
                      x1={xL}
                      y1={yTopExtra}
                      x2={xR}
                      y2={yTopExtra}
                      strokeWidth="1.3"
                    />
                  );
                })}

                {/* Per-span Midspan Top Lap Splice, Bottom Extra Bar (+As) & Waist Bar */}
                {spanGeom.map((g, si) => (
                  <g key={`sp-rebar-${si}`}>
                    <line
                      x1={g.x + g.w * 0.38}
                      y1={yTopMain + Math.max(3, 3.5 * pxPerCmY)}
                      x2={g.x + g.w * 0.62}
                      y2={yTopMain + Math.max(3, 3.5 * pxPerCmY)}
                      strokeWidth="1.15"
                    />
                    <line
                      x1={g.x + g.w * 0.14}
                      y1={beamTopY + g.hPx - coverPx - Math.max(3.5, 5.5 * pxPerCmY)}
                      x2={g.x + g.w * 0.86}
                      y2={beamTopY + g.hPx - coverPx - Math.max(3.5, 5.5 * pxPerCmY)}
                      strokeWidth="1.25"
                    />
                    {g.span.h > 90 && (
                      <line
                        x1={g.x - (jointGeom[si].hasCol ? jointGeom[si].w * 0.4 : 0)}
                        y1={beamTopY + g.hPx / 2}
                        x2={g.x + g.w + (jointGeom[si + 1].hasCol ? jointGeom[si + 1].w * 0.4 : 0)}
                        y2={beamTopY + g.hPx / 2}
                        strokeWidth="0.95"
                        strokeDasharray="8 4"
                      />
                    )}
                  </g>
                ))}
              </g>
            )}

            {/* 4. Dimensions across Continuous Spans (Distance-only labels, ZERO Ln) */}
            <DimH
              x1={hookXLeft}
              x2={leftCol.x + leftCol.w}
              yDim={beamTopY - Math.max(38, colStubPx * 0.66)}
              yExtStart={yTopMain - 4}
              label={`ldh≧${ldhCm}`}
              compact={true}
              pal={pal}
              showDim={layers.dim}
              showText={layers.text}
            />
            <DimV
              y1={beamTopY}
              y2={beamTopY + spanGeom[0].hPx}
              xDim={totalLeftX - 16}
              xExtStart={totalLeftX - 3}
              label={`h=${spanGeom[0].span.h}`}
              subLabel="梁深"
              labelLeft={true}
              pal={pal}
              showDim={layers.dim}
              showText={layers.text}
            />

            {/* Top Negative Cutoff Distances over Interior Columns (pure distance in cm, no Ln) */}
            {spanGeom.slice(0, -1).map((leftG, idx) => {
              const jg = jointGeom[idx + 1];
              if (!jg.hasCol) return null;
              const rightG = spanGeom[idx + 1];
              const leftCutW = leftG.w * 0.3;
              const rightCutW = rightG.w * 0.3;
              const leftCutCm = Math.round(leftG.span.lengthCm * 0.3);
              const rightCutCm = Math.round(rightG.span.lengthCm * 0.3);
              return (
                <g key={`top-dim-${idx}`}>
                  {leftCutW >= 36 && (
                    <DimH
                      x1={leftG.x + leftG.w * 0.7}
                      x2={jg.x}
                      yDim={beamTopY - 52}
                      yExtStart={beamTopY - 3}
                      label={`${leftCutCm} cm`}
                      compact={leftCutW < 64}
                      pal={pal}
                      showDim={layers.dim}
                      showText={layers.text}
                    />
                  )}
                  {rightCutW >= 36 && (
                    <DimH
                      x1={jg.x + jg.w}
                      x2={rightG.x + rightG.w * 0.3}
                      yDim={beamTopY - 52}
                      yExtStart={beamTopY - 3}
                      label={`${rightCutCm} cm`}
                      compact={rightCutW < 64}
                      pal={pal}
                      showDim={layers.dim}
                      showText={layers.text}
                    />
                  )}
                </g>
              );
            })}

            {/* Per-span Shear/Stirrup Zone Distances (Tier 1) + Clear Span Distances (Tier 2) — NO Ln */}
            {spanGeom.map((g, si) => {
              const tier1Y = beamTopY + baseBeamPxH + 54;
              const tier2Y = beamTopY + baseBeamPxH + 104;
              const showThreeZones = g.w >= 175 && g.endPx >= 42 && g.w - g.endPx * 2 >= 44;
              const isCompactSpan = g.w < 195;
              return (
                <g key={`bot-dim-${si}`}>
                  {/* Tier 1: Shear / Stirrup Reinforcement Zone Distances */}
                  {showThreeZones ? (
                    <>
                      <DimH
                        x1={g.x}
                        x2={g.x + g.endPx}
                        yDim={tier1Y}
                        yExtStart={beamTopY + g.hPx + 3}
                        label={`${g.endCm} cm`}
                        subLabel={`${g.span.stirrupBar.size}@${g.span.stirrupSpacingEndCm}`}
                        labelAbove={false}
                        compact={isCompactSpan}
                        pal={pal}
                        showDim={layers.dim}
                        showText={layers.text}
                      />
                      <DimH
                        x1={g.x + g.endPx}
                        x2={g.x + g.w - g.endPx}
                        yDim={tier1Y}
                        yExtStart={beamTopY + g.hPx + 3}
                        label={`${g.midCm} cm`}
                        subLabel={`${g.span.stirrupBar.size}@${g.span.stirrupSpacingMidCm}`}
                        labelAbove={false}
                        compact={isCompactSpan}
                        pal={pal}
                        showDim={layers.dim}
                        showText={layers.text}
                      />
                      <DimH
                        x1={g.x + g.w - g.endPx}
                        x2={g.x + g.w}
                        yDim={tier1Y}
                        yExtStart={beamTopY + g.hPx + 3}
                        label={`${g.endCm} cm`}
                        subLabel={`${g.span.stirrupBar.size}@${g.span.stirrupSpacingEndCm}`}
                        labelAbove={false}
                        compact={isCompactSpan}
                        pal={pal}
                        showDim={layers.dim}
                        showText={layers.text}
                      />
                    </>
                  ) : (
                    <>
                      <DimH
                        x1={g.x}
                        x2={g.x + g.w}
                        yDim={tier1Y}
                        yExtStart={beamTopY + g.hPx + 3}
                        label={
                          g.w >= 96
                            ? `${g.endCm} / ${g.midCm} / ${g.endCm} cm`
                            : `${g.endCm}/${g.midCm}/${g.endCm}`
                        }
                        subLabel={`${g.span.stirrupBar.size}@${g.span.stirrupSpacingEndCm}/${g.span.stirrupSpacingMidCm}`}
                        labelAbove={false}
                        compact={true}
                        pal={pal}
                        showDim={layers.dim}
                        showText={layers.text}
                      />
                      {layers.dim && (
                        <g stroke={pal.dim} strokeWidth="0.65">
                          <line x1={g.x + g.endPx} y1={tier1Y - 4.5} x2={g.x + g.endPx} y2={tier1Y + 4.5} />
                          <line
                            x1={g.x + g.w - g.endPx}
                            y1={tier1Y - 4.5}
                            x2={g.x + g.w - g.endPx}
                            y2={tier1Y + 4.5}
                          />
                        </g>
                      )}
                    </>
                  )}

                  {/* Tier 2: Span Distance ONLY (no Ln) */}
                  <DimH
                    x1={g.x}
                    x2={g.x + g.w}
                    yDim={tier2Y}
                    yExtStart={tier1Y + 22}
                    label={`${g.span.lengthCm} cm`}
                    labelAbove={false}
                    compact={g.w < 140}
                    pal={pal}
                    showDim={layers.dim}
                    showText={layers.text}
                  />

                  {layers.text && (
                    <g fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace" textAnchor="middle">
                      <text
                        x={g.x + g.w / 2}
                        y={beamTopY - 18}
                        fill={g.isSelected ? pal.symbol : pal.text}
                        fontSize={g.w < 120 ? '10' : '12'}
                        fontWeight="700"
                      >
                        {g.isSelected ? `▶ ${g.span.label}` : g.span.label}
                        {g.w >= 135 ? ` (${g.span.sectionLabel})` : ''}
                      </text>
                      {g.w >= 100 && (
                        <text
                          x={g.x + g.w / 2}
                          y={beamTopY + g.hPx + 20}
                          fill={pal.rebar}
                          fontSize={g.w < 135 ? '9.2' : '10.8'}
                          fontWeight="600"
                        >
                          上{g.span.zones.left.topCount}-{g.span.zones.left.topBar.size} / 下
                          {g.span.zones.mid.botCount}-{g.span.zones.mid.botBar.size}
                        </text>
                      )}
                    </g>
                  )}
                </g>
              );
            })}

            {/* Support Column IDs & Actual Column Widths (only on joints that actually have a column) */}
            {layers.text &&
              jointGeom.map((jg, ci) => {
                if (!jg.hasCol) return null;
                const colLabel =
                  continuousJointLabels && continuousJointLabels.length === nSpans + 1
                    ? continuousJointLabels[ci]
                    : null;
                const cxMid = jg.x + jg.w / 2;
                const topTagY = beamTopY - colStubPx - 14;
                return (
                  <g key={`clbl-${ci}`}>
                    {colLabel && (
                      <text
                        x={cxMid}
                        y={topTagY - 13}
                        textAnchor="middle"
                        fill={pal.titleAccent}
                        fontSize={jg.w < 26 ? '11' : '13'}
                        fontWeight="700"
                        fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace"
                        paintOrder="stroke"
                        stroke={pal.bg}
                        strokeWidth="3.5"
                        strokeLinejoin="round"
                      >
                        {colLabel}
                      </text>
                    )}
                    <text
                      x={cxMid}
                      y={topTagY}
                      textAnchor="middle"
                      fill={pal.dim}
                      fontSize={jg.w < 26 ? '9.2' : '10.5'}
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                      paintOrder="stroke"
                      stroke={pal.bg}
                      strokeWidth="3"
                      strokeLinejoin="round"
                    >
                      {jg.wCm}cm
                    </text>
                    <text
                      x={cxMid}
                      y={beamTopY + baseBeamPxH + 38}
                      textAnchor="middle"
                      fill={pal.text}
                      fontSize={jg.w < 26 ? '10' : '12'}
                      fontWeight="700"
                      fontFamily="'Microsoft JhengHei', sans-serif"
                      paintOrder="stroke"
                      stroke={pal.bg}
                      strokeWidth="3.5"
                      strokeLinejoin="round"
                    >
                      {colLabel || (beamStyle === 'girder' ? '柱' : '大梁')}
                    </text>
                  </g>
                );
              })}

            {/* Tier 3: Total Continuous Span Distance ONLY (no Ln) */}
            <DimH
              x1={beamStartX}
              x2={beamEndX}
              yDim={beamTopY + baseBeamPxH + 146}
              yExtStart={beamTopY + baseBeamPxH + 112}
              label={`${totalSpanCm} cm`}
              labelAbove={false}
              pal={pal}
              showDim={layers.dim}
              showText={layers.text}
            />

            {/* 5. Panel Subtitle (Section cut markers intentionally omitted; cross-sections are consolidated on dedicated sheets) */}
            {layers.text && (
              <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif">
                <text
                  x="700"
                  y="812"
                  textAnchor="middle"
                  fill={pal.textSub}
                  fontSize="15"
                  fontWeight="700"
                >
                  連續{beamStyle === 'girder' ? '大梁' : '小梁'}縱斷面配筋圖 · {chainTitle} ({effectiveScaleLabel})
                </text>
              </g>
            )}
          </g>
        </g>
      </g>
    );
  }

  // Single-span longitudinal elevation centered across full width (x=700), with actual left & right column widths
  const spanCm = design.lengthCm;
  const fallbackSingleColCm = Math.max(50, Math.round((design.b * 1.25) / 5) * 5);
  const leftColWidthCm =
    continuousJointWidthsCm && continuousJointWidthsCm[0] > 0
      ? continuousJointWidthsCm[0]
      : design.leftColWidthCm && design.leftColWidthCm > 0
      ? design.leftColWidthCm
      : fallbackSingleColCm;
  const rightColWidthCm =
    continuousJointWidthsCm &&
    continuousJointWidthsCm.length >= 2 &&
    continuousJointWidthsCm[continuousJointWidthsCm.length - 1] > 0
      ? continuousJointWidthsCm[continuousJointWidthsCm.length - 1]
      : design.rightColWidthCm && design.rightColWidthCm > 0
      ? design.rightColWidthCm
      : fallbackSingleColCm;
  const colStubCm = 65;
  const singleTotalRealCm = Math.max(spanCm, 50) + leftColWidthCm + rightColWidthCm;
  const singleMaxFitPxX = availElevW / Math.max(singleTotalRealCm, 1);
  const singleComfortPxX = Math.min((availElevW * 0.78) / Math.max(singleTotalRealCm, 1), pxPerCm * 2.2);
  const singlePxX = Math.min(singleMaxFitPxX, Math.max(pxPerCm, singleComfortPxX));
  const singlePxY = Math.min(
    340 / (Math.max(design.h, 40) + colStubCm * 2),
    Math.max(singlePxX, 78 / Math.max(design.h, 40))
  );
  const singleAutoScaled = Math.abs(singlePxX - pxPerCm) > pxPerCm * 0.02;
  const singleEffectiveScaleLabel = singleAutoScaled
    ? `圖面比例 1:${Math.max(1, Math.round(drawingScale * (pxPerCm / singlePxX)))}`
    : scaleLabel;

  const leftColW = Math.max(20, leftColWidthCm * singlePxX);
  const rightColW = Math.max(20, rightColWidthCm * singlePxX);
  const colStubPx = Math.max(42, Math.min(82, colStubCm * singlePxY));
  const beamW = Math.max(spanCm, 50) * singlePxX;
  const beamH = design.h * singlePxY;
  const singleTotalDrawW = leftColW + beamW + rightColW;
  const beamX = 700 - singleTotalDrawW / 2 + leftColW;
  const beamY = Math.round(376 - beamH / 2);

  const endZoneLen = Math.min(design.endZoneLengthCm, Math.floor(Math.max(spanCm, 50) * 0.45));
  const midZoneLen = Math.max(0, spanCm - endZoneLen * 2);
  const endPx = Math.min(beamW * 0.45, endZoneLen * singlePxX);
  const cutoff25Px = beamW * 0.25;
  const cutoff30Px = beamW * 0.3;
  const lapStartX = beamX + beamW * 0.38;
  const lapEndX = beamX + beamW * 0.62;
  const botLapStartX = beamX + endPx + Math.max(12, 20 * singlePxX);
  const botLapEndX = Math.min(beamX + beamW - endPx - 10, botLapStartX + Math.max(30, 60 * singlePxX));

  const dbMain = Math.max(design.zones.left.topBar.db, design.zones.mid.botBar.db);
  const ldhCm = Math.max(20, Math.round((0.075 * params.fy * dbMain) / Math.sqrt(params.fc)));
  const lstCm = Math.max(40, Math.round(1.3 * 40 * dbMain));
  const lapStirrupSpacing = Math.min(10, Math.floor(design.d / 4));
  const hasWaistBars = design.h > 90;
  const cutoff25Cm = Math.max(ldhCm, Math.round(spanCm * 0.25));
  const cutoff30Cm = Math.max(ldhCm, Math.round(spanCm * 0.3));

  const firstStirrupPx = Math.max(2.5, 5 * singlePxX);
  const stirrupXs: number[] = [];
  const stepEndPx = Math.max(3, design.stirrupSpacingEndCm * singlePxX);
  const stepMidPx = Math.max(5, design.stirrupSpacingMidCm * singlePxX);
  const stepLapPx = Math.max(3, lapStirrupSpacing * singlePxX);

  for (let x = firstStirrupPx; x <= endPx; x += stepEndPx) stirrupXs.push(x);
  for (let x = endPx + stepMidPx; x < beamW - endPx; ) {
    const absX = beamX + x;
    const inLap = absX >= lapStartX && absX <= lapEndX;
    stirrupXs.push(x);
    x += inLap ? stepLapPx : stepMidPx;
  }
  for (let x = beamW - endPx; x <= beamW - firstStirrupPx; x += stepEndPx) stirrupXs.push(x);

  const coverPx = Math.max(4, (params.cover + design.stirrupBar.db) * singlePxY);
  const hookSetbackLeftPx = Math.min(leftColW * 0.35, 7 * singlePxX);
  const hookSetbackRightPx = Math.min(rightColW * 0.35, 7 * singlePxX);
  const hookXLeft = beamX - leftColW + hookSetbackLeftPx;
  const hookXRight = beamX + beamW + rightColW - hookSetbackRightPx;
  const yTopMain = beamY + coverPx;
  const yTopExtra = yTopMain + Math.max(4, 6 * singlePxY);
  const yBotMain = beamY + beamH - coverPx;
  const yBotExtra = yBotMain - Math.max(4, 6 * singlePxY);
  const hookDropPx = Math.min(beamH * 0.65, 36 * singlePxY);

  return (
    <g>
      <g clipPath="url(#rc05-full-clip)">
        <g>
      {/* === 1. CONCRETE OUTLINE (MONOLITHIC BEAM-COLUMN JOINT + ZIGZAG BREAK LINES) === */}
      {layers.conc && (
        <g>
          {/* Concrete Fills */}
          <rect
            x={beamX - leftColW}
            y={beamY - colStubPx}
            width={leftColW}
            height={beamH + colStubPx * 2}
            fill={pal.concFill}
            stroke="none"
          />
          <rect
            x={beamX + beamW}
            y={beamY - colStubPx}
            width={rightColW}
            height={beamH + colStubPx * 2}
            fill={pal.concFill}
            stroke="none"
          />
          <rect x={beamX} y={beamY} width={beamW} height={beamH} fill={pal.concFill} stroke="none" />

          {/* Left Column Outline (actual column width leftColWidthCm) */}
          <path
            d={`M ${beamX} ${beamY} L ${beamX} ${beamY - colStubPx} L ${beamX - leftColW} ${beamY - colStubPx} L ${beamX - leftColW} ${beamY + beamH + colStubPx} L ${beamX} ${beamY + beamH + colStubPx} L ${beamX} ${beamY + beamH}`}
            fill="none"
            stroke={pal.conc}
            strokeWidth="1.35"
          />
          <line
            x1={beamX}
            y1={beamY}
            x2={beamX}
            y2={beamY + beamH}
            stroke={pal.conc}
            strokeWidth="0.65"
            strokeDasharray="3 3"
            strokeOpacity="0.45"
          />
          <BreakLineH x1={beamX - leftColW} x2={beamX} y={beamY - colStubPx} stroke={pal.conc} />
          <BreakLineH x1={beamX - leftColW} x2={beamX} y={beamY + beamH + colStubPx} stroke={pal.conc} />

          {/* Right Column Outline (actual column width rightColWidthCm) */}
          <path
            d={`M ${beamX + beamW} ${beamY} L ${beamX + beamW} ${beamY - colStubPx} L ${beamX + beamW + rightColW} ${beamY - colStubPx} L ${beamX + beamW + rightColW} ${beamY + beamH + colStubPx} L ${beamX + beamW} ${beamY + beamH + colStubPx} L ${beamX + beamW} ${beamY + beamH}`}
            fill="none"
            stroke={pal.conc}
            strokeWidth="1.35"
          />
          <line
            x1={beamX + beamW}
            y1={beamY}
            x2={beamX + beamW}
            y2={beamY + beamH}
            stroke={pal.conc}
            strokeWidth="0.65"
            strokeDasharray="3 3"
            strokeOpacity="0.45"
          />
          <BreakLineH x1={beamX + beamW} x2={beamX + beamW + rightColW} y={beamY - colStubPx} stroke={pal.conc} />
          <BreakLineH
            x1={beamX + beamW}
            x2={beamX + beamW + rightColW}
            y={beamY + beamH + colStubPx}
            stroke={pal.conc}
          />

          {/* Main Beam Top & Bottom Edges */}
          <line x1={beamX} y1={beamY} x2={beamX + beamW} y2={beamY} stroke={pal.conc} strokeWidth="1.45" />
          <line
            x1={beamX}
            y1={beamY + beamH}
            x2={beamX + beamW}
            y2={beamY + beamH}
            stroke={pal.conc}
            strokeWidth="1.45"
          />

          {/* Subtle dashed outlines for intermediate secondary beams (小梁) crossed within this column-to-column bay */}
          {(design.secondaryBeamOffsetsCm || []).map((offCm, oi) => {
            const sbX = beamX + offCm * singlePxX;
            const sbW = Math.max(12, Math.min(34, 30 * singlePxX));
            const sbH = Math.max(28, beamH * 0.72);
            return (
              <g key={`single-sb-${oi}`}>
                <rect
                  x={sbX - sbW / 2}
                  y={beamY}
                  width={sbW}
                  height={sbH}
                  fill="none"
                  stroke={pal.conc}
                  strokeWidth="1.0"
                  strokeDasharray="4 3"
                  strokeOpacity="0.72"
                />
                {layers.text && (
                  <text
                    x={sbX}
                    y={beamY + sbH + 12}
                    textAnchor="middle"
                    fill={pal.textSub}
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="'Microsoft JhengHei', sans-serif"
                  >
                    小梁
                  </text>
                )}
              </g>
            );
          })}
        </g>
      )}

      {/* === 2. STIRRUPS ALONG ELEVATION === */}
      {layers.stirrup && (
        <g stroke={pal.stirrup} strokeWidth="0.8" strokeOpacity="0.88">
          {stirrupXs.map((sx, idx) => (
            <line
              key={idx}
              x1={beamX + sx}
              y1={beamY + coverPx * 0.7}
              x2={beamX + sx}
              y2={beamY + beamH - coverPx * 0.7}
            />
          ))}
        </g>
      )}

      {/* === 3. LONGITUDINAL REBARS (MAGENTA, 90° HOOKS, CUTOFFS, LAP SPLICES, WAIST BARS) === */}
      {layers.rebar && (
        <g stroke={pal.rebar} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {/* Top Continuous Main Bar with 90-deg standard hooks (rounded bends) */}
          <path
            strokeWidth="1.75"
            d={`M ${hookXLeft} ${yTopMain + hookDropPx}
                L ${hookXLeft} ${yTopMain + 4}
                Q ${hookXLeft} ${yTopMain} ${hookXLeft + 4} ${yTopMain}
                L ${hookXRight - 4} ${yTopMain}
                Q ${hookXRight} ${yTopMain} ${hookXRight} ${yTopMain + 4}
                L ${hookXRight} ${yTopMain + hookDropPx}`}
          />
          {/* Top Lap Splice visual double-bar indicator at midspan */}
          <line
            x1={lapStartX}
            y1={yTopMain + Math.max(3, 3.5 * singlePxY)}
            x2={lapEndX}
            y2={yTopMain + Math.max(3, 3.5 * singlePxY)}
            strokeWidth="1.25"
          />
          <line x1={lapStartX} y1={yTopMain + 1} x2={lapStartX} y2={yTopMain + 7} strokeWidth="0.95" />
          <line x1={lapEndX} y1={yTopMain + 1} x2={lapEndX} y2={yTopMain + 7} strokeWidth="0.95" />

          {/* Top Support Negative Moment Extra Bars (-As) */}
          <path
            strokeWidth="1.35"
            d={`M ${hookXLeft + 4} ${yTopExtra + hookDropPx * 0.7}
                L ${hookXLeft + 4} ${yTopExtra + 3}
                Q ${hookXLeft + 4} ${yTopExtra} ${hookXLeft + 8} ${yTopExtra}
                L ${beamX + cutoff30Px} ${yTopExtra}`}
          />
          <path
            strokeWidth="1.35"
            d={`M ${beamX + beamW - cutoff30Px} ${yTopExtra}
                L ${hookXRight - 8} ${yTopExtra}
                Q ${hookXRight - 4} ${yTopExtra} ${hookXRight - 4} ${yTopExtra + 3}
                L ${hookXRight - 4} ${yTopExtra + hookDropPx * 0.7}`}
          />

          {/* Bottom Continuous Main Bar with 90-deg hooks upward into columns */}
          <path
            strokeWidth="1.75"
            d={`M ${hookXLeft} ${yBotMain - hookDropPx}
                L ${hookXLeft} ${yBotMain - 4}
                Q ${hookXLeft} ${yBotMain} ${hookXLeft + 4} ${yBotMain}
                L ${hookXRight - 4} ${yBotMain}
                Q ${hookXRight} ${yBotMain} ${hookXRight} ${yBotMain - 4}
                L ${hookXRight} ${yBotMain - hookDropPx}`}
          />
          {/* Bottom Positive Moment Extra Bar (+As) */}
          <line
            x1={beamX + beamW * 0.14}
            y1={yBotExtra}
            x2={beamX + beamW * 0.86}
            y2={yBotExtra}
            strokeWidth="1.35"
          />
          {/* Bottom Lap Splice outside plastic hinge zone */}
          <line
            x1={botLapStartX}
            y1={yBotMain - 5}
            x2={botLapEndX}
            y2={yBotMain - 5}
            strokeWidth="1.25"
          />
          <line x1={botLapStartX} y1={yBotMain - 9} x2={botLapStartX} y2={yBotMain - 1} strokeWidth="0.95" />
          <line x1={botLapEndX} y1={yBotMain - 9} x2={botLapEndX} y2={yBotMain - 1} strokeWidth="0.95" />

          {/* Beam Waist / Skin Bars when h > 90cm */}
          {hasWaistBars && (
            <line
              x1={beamX - leftColW + 24}
              y1={beamY + beamH / 2}
              x2={beamX + beamW + rightColW - 24}
              y2={beamY + beamH / 2}
              strokeWidth="0.95"
              strokeDasharray="10 4"
            />
          )}
        </g>
      )}

      {/* === 4. DIMENSION LINES (Distance-only span & shear rebar labels, actual column widths, ZERO Ln) === */}
      {/* Left & Right Column Actual Widths + Hook Setback */}
      <DimH
        x1={beamX - leftColW}
        x2={beamX}
        yDim={beamY - Math.max(96, colStubPx + 20)}
        yExtStart={beamY - colStubPx - 2}
        label={`${leftColWidthCm} cm`}
        compact={leftColW < 58}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={beamX + beamW}
        x2={beamX + beamW + rightColW}
        yDim={beamY - Math.max(96, colStubPx + 20)}
        yExtStart={beamY - colStubPx - 2}
        label={`${rightColWidthCm} cm`}
        compact={rightColW < 58}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={hookXLeft}
        x2={beamX}
        yDim={beamY - 52}
        yExtStart={yTopMain - 4}
        label={`ldh≧${ldhCm}cm`}
        compact={leftColW < 70}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Top Tier 1: Negative Cutoff & Top Lap Splice Distances (pure cm distances, NO Ln) */}
      <DimH
        x1={beamX}
        x2={beamX + cutoff25Px}
        yDim={beamY - 58}
        yExtStart={beamY - 3}
        label={`${cutoff25Cm} cm`}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={lapStartX}
        x2={lapEndX}
        yDim={beamY - 58}
        yExtStart={yTopMain - 2}
        label={`上層搭接 ${lstCm} cm`}
        subLabel={`搭接區箍筋≦${lapStirrupSpacing}cm`}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={beamX + beamW - cutoff30Px}
        x2={beamX + beamW}
        yDim={beamY - 58}
        yExtStart={beamY - 3}
        label={`${cutoff30Cm} cm`}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* First stirrup 5cm (TYP.) callout */}
      {layers.dim && layers.text && (
        <g>
          <line x1={beamX + firstStirrupPx} y1={beamY - 26} x2={beamX + firstStirrupPx} y2={beamY} stroke={pal.dim} strokeWidth="0.9" />
          <text
            x={beamX + firstStirrupPx + 6}
            y={beamY - 12}
            fill={pal.text}
            fontSize="11"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            5cm (TYP.)
          </text>
          {/* Hook setback callout on left column */}
          <text
            x={beamX - leftColW - 10}
            y={beamY - 40}
            textAnchor="end"
            fill={pal.text}
            fontSize="11"
            fontWeight="500"
            fontFamily="'Microsoft JhengHei', sans-serif"
          >
            大於 5cm
          </text>
          <text
            x={beamX - leftColW - 10}
            y={beamY - 25}
            textAnchor="end"
            fill={pal.text}
            fontSize="11"
            fontWeight="500"
            fontFamily="'Microsoft JhengHei', sans-serif"
          >
            小於 9cm
          </text>
        </g>
      )}

      {/* Beam Depth h on Left */}
      <DimV
        y1={beamY}
        y2={beamY + beamH}
        xDim={beamX - leftColW - 20}
        xExtStart={beamX - leftColW - 3}
        label={`h=${design.h}`}
        subLabel="梁深"
        labelLeft={true}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Bottom Tier 1: Shear / Stirrup Reinforcement Zone Distances ONLY + Stirrup Spacing */}
      <DimH
        x1={beamX}
        x2={beamX + endPx}
        yDim={beamY + beamH + 56}
        yExtStart={beamY + beamH + 3}
        label={`${endZoneLen} cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm`}
        labelAbove={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={beamX + endPx}
        x2={beamX + beamW - endPx}
        yDim={beamY + beamH + 56}
        yExtStart={beamY + beamH + 3}
        label={`${midZoneLen} cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingMidCm}cm`}
        labelAbove={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />
      <DimH
        x1={beamX + beamW - endPx}
        x2={beamX + beamW}
        yDim={beamY + beamH + 56}
        yExtStart={beamY + beamH + 3}
        label={`${endZoneLen} cm`}
        subLabel={`${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm`}
        labelAbove={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Bottom Tier 2: Span Distance ONLY (no Ln) */}
      <DimH
        x1={beamX}
        x2={beamX + beamW}
        yDim={beamY + beamH + 108}
        yExtStart={beamY + beamH + 64}
        label={`${spanCm} cm`}
        labelAbove={false}
        pal={pal}
        showDim={layers.dim}
        showText={layers.text}
      />

      {/* Support labels (with connected column IDs) & rebar quantity callouts */}
      {layers.text && (() => {
        const leftColLabel = continuousJointLabels?.[0] || null;
        const rightColLabel =
          continuousJointLabels && continuousJointLabels.length >= 2
            ? continuousJointLabels[continuousJointLabels.length - 1]
            : null;
        const singleTopTagY = Math.min(beamY - colStubPx - 16, beamY - 120);
        return (
        <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif">
          {leftColLabel && (
            <text
              x={beamX - leftColW / 2}
              y={singleTopTagY}
              textAnchor="middle"
              fill={pal.titleAccent}
              fontSize="14"
              fontWeight="700"
              fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace"
              paintOrder="stroke"
              stroke={pal.bg}
              strokeWidth="3.5"
              strokeLinejoin="round"
            >
              {leftColLabel}
            </text>
          )}
          {rightColLabel && (
            <text
              x={beamX + beamW + rightColW / 2}
              y={singleTopTagY}
              textAnchor="middle"
              fill={pal.titleAccent}
              fontSize="14"
              fontWeight="700"
              fontFamily="JetBrains Mono, 'Microsoft JhengHei', monospace"
              paintOrder="stroke"
              stroke={pal.bg}
              strokeWidth="3.5"
              strokeLinejoin="round"
            >
              {rightColLabel}
            </text>
          )}
          <text
            x={beamX - leftColW / 2}
            y={beamY + beamH + 46}
            textAnchor="middle"
            fill={pal.text}
            fontSize="13"
            fontWeight="700"
            paintOrder="stroke"
            stroke={pal.bg}
            strokeWidth="3.5"
            strokeLinejoin="round"
          >
            {leftColLabel || (beamStyle === 'girder' ? '柱' : '大梁')}
          </text>
          <text
            x={beamX + beamW + rightColW / 2}
            y={beamY + beamH + 46}
            textAnchor="middle"
            fill={pal.text}
            fontSize="13"
            fontWeight="700"
            paintOrder="stroke"
            stroke={pal.bg}
            strokeWidth="3.5"
            strokeLinejoin="round"
          >
            {rightColLabel || (beamStyle === 'girder' ? '柱' : '大梁')}
          </text>
          {/* Rebar callouts along span */}
          <text x={beamX + endPx * 0.55} y={beamY - 24} textAnchor="middle" fill={pal.rebar} fontSize="11.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            -As: {design.zones.left.topCount}-{design.zones.left.topBar.size}
          </text>
          <text x={beamX + beamW / 2} y={beamY - 24} textAnchor="middle" fill={pal.rebar} fontSize="11.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            連續: {design.zones.mid.topCount}-{design.zones.mid.topBar.size}
          </text>
          <text x={beamX + beamW - endPx * 0.55} y={beamY - 24} textAnchor="middle" fill={pal.rebar} fontSize="11.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            -As: {design.zones.right.topCount}-{design.zones.right.topBar.size}
          </text>
          <text x={beamX + beamW / 2} y={beamY + beamH + 22} textAnchor="middle" fill={pal.rebar} fontSize="11.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            +As: {design.zones.mid.botCount}-{design.zones.mid.botBar.size} (所有鋼筋必須連續 · &gt;As/2)
          </text>
        </g>
        );
      })()}

      {/* === 5. PANEL SUBTITLE (Section cut markers intentionally omitted; cross-sections are consolidated on dedicated sheets) === */}
      {layers.text && (
        <g fontFamily="'Microsoft JhengHei', 'Noto Sans TC', sans-serif">
          <text
            x="700"
            y="812"
            textAnchor="middle"
            fill={pal.textSub}
            fontSize="15"
            fontWeight="700"
          >
            {beamStyle === 'girder' ? '大梁縱斷面配筋圖' : '小梁縱斷面配筋圖'} · {design.label} ({singleEffectiveScaleLabel})
          </text>
        </g>
      )}
        </g>
      </g>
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
  continuousJointWidthsCm?: number[]
): Rc05SnapPoint[] {
  const pts: Rc05SnapPoint[] = [];
  const pxPerCm = getPxPerCm(sheetSize, drawingScale);
  const frameSpec = RC05_SHEET_FRAMES[sheetSize];
  const borderInset = Math.round((frameSpec.marginMm / frameSpec.widthMm) * 1400);
  const innerInset = borderInset + 8;
  const availElevW = Math.max(1080, 1400 - innerInset * 2 - 110);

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
      const defaultColWidthCm = Math.max(50, Math.round((design.b * 1.25) / 5) * 5);
      const colStubCm = 65;

      if (spans.length >= 2) {
        const nSpans = spans.length;
        const jointSupports: boolean[] = Array.from({ length: nSpans + 1 }, (_, i) => {
          if (i === 0 || i === nSpans) return true;
          return continuousJointSupports && continuousJointSupports.length === nSpans + 1
            ? Boolean(continuousJointSupports[i])
            : true;
        });
        const jointWidthsCm: number[] = Array.from({ length: nSpans + 1 }, (_, i) => {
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
          return defaultColWidthCm;
        });
        const totalSpanCm = spans.reduce((acc, s) => acc + Math.max(s.lengthCm, 50), 0);
        const totalColsCm = jointWidthsCm.reduce((acc, w) => acc + w, 0);
        const totalRealWidthCm = totalSpanCm + totalColsCm;
        const maxBeamCm = Math.max(...spans.map((s) => s.h), 40);
        const maxFitPxX = availElevW / Math.max(totalRealWidthCm, 1);
        const comfortableMinPxX = Math.min(780 / Math.max(totalRealWidthCm, 1), pxPerCm * 2.0);
        const pxPerCmX = Math.min(maxFitPxX, Math.max(pxPerCm, comfortableMinPxX));
        const pxPerCmY = Math.min(
          340 / (maxBeamCm + colStubCm * 2),
          Math.max(pxPerCmX, 68 / Math.max(maxBeamCm, 40))
        );
        const jointWidthsPx = jointWidthsCm.map((wCm, i) =>
          jointSupports[i] ? Math.max(10, wCm * pxPerCmX) : 0
        );
        const colStubPx = Math.max(38, Math.min(74, colStubCm * pxPerCmY));
        const totalW =
          totalSpanCm * pxPerCmX + jointWidthsPx.reduce((acc, w) => acc + w, 0);
        const totalLeftX = 700 - totalW / 2;
        const baseBeamPxH = maxBeamCm * pxPerCmY;
        const beamTopY = Math.round(356 - baseBeamPxH / 2);

        let cursorX = totalLeftX;
        for (let i = 0; i < nSpans; i++) {
          if (jointSupports[i]) {
            const jw = jointWidthsPx[i];
            pushRectSnaps(cursorX, beamTopY - colStubPx, jw, baseBeamPxH + colStubPx * 2);
            cursorX += jw;
          }
          const sp = spans[i];
          const spW = Math.max(sp.lengthCm, 50) * pxPerCmX;
          const hPx = sp.h * pxPerCmY;
          pushRectSnaps(cursorX, beamTopY, spW, hPx);
          cursorX += spW;
        }
        pushRectSnaps(
          cursorX,
          beamTopY - colStubPx,
          jointWidthsPx[nSpans],
          baseBeamPxH + colStubPx * 2
        );
      } else {
        const leftColWidthCm =
          continuousJointWidthsCm && continuousJointWidthsCm[0] > 0
            ? continuousJointWidthsCm[0]
            : design.leftColWidthCm && design.leftColWidthCm > 0
            ? design.leftColWidthCm
            : defaultColWidthCm;
        const rightColWidthCm =
          continuousJointWidthsCm &&
          continuousJointWidthsCm.length >= 2 &&
          continuousJointWidthsCm[continuousJointWidthsCm.length - 1] > 0
            ? continuousJointWidthsCm[continuousJointWidthsCm.length - 1]
            : design.rightColWidthCm && design.rightColWidthCm > 0
            ? design.rightColWidthCm
            : defaultColWidthCm;
        const singleTotalRealCm = Math.max(design.lengthCm, 50) + leftColWidthCm + rightColWidthCm;
        const singleMaxFitPxX = availElevW / Math.max(singleTotalRealCm, 1);
        const singleComfortPxX = Math.min((availElevW * 0.78) / Math.max(singleTotalRealCm, 1), pxPerCm * 2.2);
        const singlePxX = Math.min(singleMaxFitPxX, Math.max(pxPerCm, singleComfortPxX));
        const singlePxY = Math.min(
          340 / (Math.max(design.h, 40) + colStubCm * 2),
          Math.max(singlePxX, 78 / Math.max(design.h, 40))
        );
        const leftColW = Math.max(20, leftColWidthCm * singlePxX);
        const rightColW = Math.max(20, rightColWidthCm * singlePxX);
        const colStubPx = Math.max(42, Math.min(82, colStubCm * singlePxY));
        const beamW = Math.max(design.lengthCm, 50) * singlePxX;
        const beamH = design.h * singlePxY;
        const beamX = 700 - (leftColW + beamW + rightColW) / 2 + leftColW;
        const beamY = Math.round(376 - beamH / 2);
        const endPx = Math.min(beamW * 0.45, design.endZoneLengthCm * singlePxX);

        pushRectSnaps(beamX, beamY, beamW, beamH);
        pushRectSnaps(beamX - leftColW, beamY - colStubPx, leftColW, beamH + colStubPx * 2);
        pushRectSnaps(beamX + beamW, beamY - colStubPx, rightColW, beamH + colStubPx * 2);

        for (const ix of [beamX + endPx, beamX + beamW - endPx, beamX + beamW * 0.25, beamX + beamW * 0.75]) {
          pts.push({ x: ix, y: beamY, kind: 'INT', label: '交點 INT' });
          pts.push({ x: ix, y: beamY + beamH, kind: 'INT', label: '交點 INT' });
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
