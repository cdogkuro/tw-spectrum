import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Folder,
  FolderOpen,
  Layers,
  LayoutGrid,
  ListTree,
  Minus,
  Plus,
  Rows3,
  Search,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import {
  FrameDef,
  getMidasRebarForFrame,
  hasMidasRebarData,
  MidasRebarSortMode,
  StructuralModel,
} from '../types/structural';
import { downloadTextFile } from '../utils/etabsBridge';
import {
  generateAllColumnsA1Dxf,
  generateBatchRebarDxf,
  generateSingleMemberDxf,
} from '../utils/dxfGenerator';
import {
  buildBeamCrossSectionSteelGeometry,
  buildColumnCrossSectionSteelGeometry,
  primitivesToSvgPath,
} from '../utils/stirrupHookGeometry';
import {
  buildDrawingCatalog,
  DrawingCatalog,
  findDrawingSheetForFrame,
} from '../utils/drawingCatalog';
import { formatStoryMemberLabel } from '../utils/storyConvention';
import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  BeamZoneRebar,
  buildColumnToColumnBeamChain,
  buildMergedStoryBeamDesigns,
  buildRebarDesignFromMidas,
  buildStackedBeamElevationRows,
  ColumnRebarDesignResult,
  computeBeamStirrupEndZoneCm,
  computeGirderCutoffPlan,
  ConcreteDesignParams,
  DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM,
  DEFAULT_BEAM_DETAILING_SETTINGS,
  designMemberRebar,
  findContinuousBeamChain,
  getBeamDetailingRatios,
  getColumnMidZoneStirrup,
  getGoverningEnvelopeResults,
  isTopRoofStory,
  STIRRUP_SPACING_CANDIDATES_CM,
} from '../utils/twConcreteCode';
import { BeamDetailingSettingsModal } from './BeamDetailingSettingsModal';
import {
  ColumnScheduleCadView,
  FrameElevationCadView,
  GeneralNotesCadView,
  StructuralPlanCadView,
} from './CadDrawingViews';
import {
  buildBeamSectionSheets,
  CadSheetEdits,
  EMPTY_CAD_SHEET_EDITS,
  Rc05BeamStyle,
  Rc05BeamViewMode,
  Rc05DrawingScale,
  Rc05SheetSize,
} from './Rc05RebarSheetSvg';
import { MgnRebarCompareView } from './MgnRebarCompareView';
import { RebarPreviewModal } from './RebarPreviewModal';

interface RebarDetailingViewProps {
  model: StructuralModel;
  selectedFrameId: string | null;
  onSelectFrame: (frameId: string) => void;
  onLocateIn3D: (frameId: string) => void;
  concreteParams: ConcreteDesignParams;
  onChangeConcreteParams: React.Dispatch<React.SetStateAction<ConcreteDesignParams>>;
  rebarSourceMode: 'midas' | 'recalc';
  onChangeRebarSourceMode: (mode: 'midas' | 'recalc') => void;
  midasRebarSortMode?: MidasRebarSortMode;
  onChangeMidasRebarSortMode?: (mode: MidasRebarSortMode) => void;
  drawingCatalog?: DrawingCatalog;
  jumpRequestCounter?: number;
}

interface CadLayerVisibility {
  conc: boolean;
  main: boolean;
  stirrup: boolean;
  dim: boolean;
  text: boolean;
}

const BeamSectionSvg: React.FC<{
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  stirrupLegs?: number;
  inConfinementZone?: boolean;
  zone: BeamZoneRebar;
  title?: string;
  stirrupNote: string;
  drawingScale?: Rc05DrawingScale;
  layers: CadLayerVisibility;
}> = ({ b, h, cover, stirrupDb, stirrupLegs = 2, inConfinementZone = true, zone, title, stirrupNote, drawingScale = 20, layers }) => {
  const slabH = Math.min(18, Math.max(10, Math.round(h * 0.25)));
  const slabExt = Math.max(5, Math.min(10, Math.round(b * 0.14 * 10) / 10));
  const extGap = 4.0;
  const dimBotOff = Math.max(17, Math.min(24, Math.round(h * 0.36)));
  const dimRightOff = Math.max(17, Math.min(24, Math.round(b * 0.52)));
  const tickHalf = Math.max(1.8, Math.min(3.2, Math.min(b, h) * 0.065));
  const extOver = Math.max(2.2, Math.min(3.6, tickHalf * 1.15));
  const dimOver = Math.max(2.0, Math.min(3.2, tickHalf * 1.05));
  const dimFs = Math.max(8.5, Math.min(12.0, Math.min(b, h) * 0.25));

  // Isotropic true-cm SVG coordinate space (1 unit = 1 cm) so aspect ratio b:h is always exact
  const padL = 10;
  const padT = 8;
  const padR = 10;
  const padB = 10;
  const ox = padL + slabExt;
  const oy = padT;
  const svgW = ox + b + slabExt + dimRightOff + extOver + padR;
  const svgH = oy + h + dimBotOff + extOver + padB;

  const inset = Math.min(b * 0.22, h * 0.22, cover);
  const dTop1 = zone.topBar.db;
  const dTop2 = (zone.topBar2 || zone.topBar).db;
  const dBot1 = zone.botBar.db;
  const dBot2 = (zone.botBar2 || zone.botBar).db;
  const rTop1 = (dTop1 / 2) * 1.05;
  const rTop2 = (dTop2 / 2) * 1.05;
  const rBot1 = (dBot1 / 2) * 1.05;
  const rBot2 = (dBot2 / 2) * 1.05;

  const yDimBot = oy + h + dimBotOff;
  const xDimRightExt = ox + b + slabExt + extGap;
  const xDimRight = ox + b + slabExt + dimRightOff;
  const rightNumX = xDimRight - 3.6;
  const rightNumY = oy + h / 2;
  const swConc = 0.50;
  const swStirrup = 0.42;
  const swDim = 0.30;
  const swTick = 0.48;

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
  const yTop1 = oy + (h - barLayout.yTop1);
  const yTop2 = oy + (h - barLayout.yTop2);
  const yBot1 = oy + (h - barLayout.yBot1);
  const yBot2 = oy + (h - barLayout.yBot2);
  const top1Xs = barLayout.top1Xs.map((x) => ox + x);
  const top2Xs = barLayout.top2Xs.map((x) => ox + x);
  const bot1Xs = barLayout.bot1Xs.map((x) => ox + x);
  const bot2Xs = barLayout.bot2Xs.map((x) => ox + x);
  const uStirrupPath = primitivesToSvgPath(beamSteel.uStirrup, ox, oy, h, 1);
  const capTiePath = primitivesToSvgPath(beamSteel.capTie, ox, oy, h, 1);
  const crosstiesPath =
    beamSteel.crossties.length > 0
      ? primitivesToSvgPath(beamSteel.crossties, ox, oy, h, 1)
      : '';

  const topStr =
    zone.topLayers[1] > 0
      ? `${zone.topLayers[0]}-${zone.topBar.metricName}/${zone.topLayers[1]}-${(zone.topBar2 || zone.topBar).metricName}`
      : `${zone.topCount}-${zone.topBar.metricName}`;
  const botStr =
    zone.botLayers[1] > 0
      ? `${zone.botLayers[0]}-${zone.botBar.metricName}/${zone.botLayers[1]}-${(zone.botBar2 || zone.botBar).metricName}`
      : `${zone.botCount}-${zone.botBar.metricName}`;

  return (
    <div className="rounded-md bg-black border border-slate-700/90 p-3 flex flex-col items-center">
      <div className="w-full flex items-center justify-between text-xs font-semibold text-slate-200 pb-1.5 mb-2 border-b border-white/70">
        <span>{title || zone.zoneName}</span>
        <span className="text-[10.5px] font-mono text-amber-300">1:{drawingScale}</span>
      </div>
      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[225px] h-auto select-none bg-black">
        <rect x="0" y="0" width={svgW} height={svgH} fill="#000000" />

        {/* Magenta open-ended T-beam concrete outline with slab shoulders */}
        {layers.conc && (
          <g stroke="#ff00ff" strokeWidth={swConc} fill="none" strokeLinejoin="miter">
            <line x1={ox - slabExt} y1={oy} x2={ox + b + slabExt} y2={oy} />
            <polyline
              points={`${ox - slabExt},${oy + slabH} ${ox},${oy + slabH} ${ox},${oy + h} ${ox + b},${oy + h} ${ox + b},${oy + slabH} ${ox + b + slabExt},${oy + slabH}`}
            />
          </g>
        )}

        {/* Two-piece seismic beam stirrup (U-stirrup 135° + cap tie 135°/90°) & crossties */}
        {layers.stirrup && (
          <g fill="none" stroke="#00ff00" strokeLinecap="round" strokeLinejoin="round">
            <path d={uStirrupPath} strokeWidth={swStirrup} />
            <path d={capTiePath} strokeWidth={swStirrup * 0.92} />
            {crosstiesPath && <path d={crosstiesPath} strokeWidth={swStirrup * 0.9} />}
          </g>
        )}

        {/* Bright red solid filled longitudinal main bars (Layer 2 vertically aligned with Layer 1 per §25.2.2) */}
        {layers.main && (
          <g>
            {top1Xs.map((cx, i) => (
              <circle key={`t1-${i}`} cx={cx} cy={yTop1} r={rTop1} fill="#ff0000" stroke="none" />
            ))}
            {top2Xs.map((cx, i) => (
              <circle key={`t2-${i}`} cx={cx} cy={yTop2} r={rTop2} fill="#ff0000" stroke="none" />
            ))}
            {bot1Xs.map((cx, i) => (
              <circle key={`b1-${i}`} cx={cx} cy={yBot1} r={rBot1} fill="#ff0000" stroke="none" />
            ))}
            {bot2Xs.map((cx, i) => (
              <circle key={`b2-${i}`} cx={cx} cy={yBot2} r={rBot2} fill="#ff0000" stroke="none" />
            ))}
            {h > 90 && (
              <>
                <circle cx={ox + inset + 1.05} cy={oy + h / 2} r={0.75} fill="#ff0000" />
                <circle cx={ox + b - inset - 1.05} cy={oy + h / 2} r={0.75} fill="#ff0000" />
              </>
            )}
          </g>
        )}

        {/* Green 45° architectural tick-slash dimensions: b at bottom & rotated -90° h on right */}
        {layers.dim && (
          <g stroke="#00ff00" fill="none" strokeLinecap="round">
            <g strokeWidth={swDim}>
              <line x1={ox} y1={oy + h + extGap} x2={ox} y2={yDimBot + extOver} />
              <line x1={ox + b} y1={oy + h + extGap} x2={ox + b} y2={yDimBot + extOver} />
              <line x1={ox - dimOver} y1={yDimBot} x2={ox + b + dimOver} y2={yDimBot} />

              <line x1={xDimRightExt} y1={oy} x2={xDimRight + extOver} y2={oy} />
              <line x1={xDimRightExt} y1={oy + h} x2={xDimRight + extOver} y2={oy + h} />
              <line x1={xDimRight} y1={oy - dimOver} x2={xDimRight} y2={oy + h + dimOver} />
            </g>
            <g strokeWidth={swTick}>
              <line x1={ox - tickHalf} y1={yDimBot + tickHalf} x2={ox + tickHalf} y2={yDimBot - tickHalf} />
              <line x1={ox + b - tickHalf} y1={yDimBot + tickHalf} x2={ox + b + tickHalf} y2={yDimBot - tickHalf} />
              <line x1={xDimRight - tickHalf} y1={oy + tickHalf} x2={xDimRight + tickHalf} y2={oy - tickHalf} />
              <line x1={xDimRight - tickHalf} y1={oy + h + tickHalf} x2={xDimRight + tickHalf} y2={oy + h - tickHalf} />
            </g>
          </g>
        )}

        {/* Pure numeric green dimension values */}
        {layers.text && (
          <g
            fill="#00ff00"
            fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
            fontSize={dimFs}
          >
            <text x={ox + b / 2} y={yDimBot - 3.2} textAnchor="middle">
              {b}
            </text>
            <text
              x={rightNumX}
              y={rightNumY}
              textAnchor="middle"
              dominantBaseline="central"
              transform={`rotate(-90, ${rightNumX}, ${rightNumY})`}
            >
              {h}
            </text>
          </g>
        )}
      </svg>

      <div className="w-full mt-2 pt-2 border-t border-slate-800/80 space-y-1 text-[11px] font-mono tabular-nums text-slate-400">
        <div className="flex justify-between">
          <span>上層筋</span>
          <span className="text-emerald-300">
            {topStr} ({zone.topProvided.toFixed(1)} cm²)
          </span>
        </div>
        <div className="flex justify-between">
          <span>下層筋</span>
          <span className="text-emerald-300">
            {botStr} ({zone.botProvided.toFixed(1)} cm²)
          </span>
        </div>
        <div className="flex justify-between">
          <span>箍筋配置</span>
          <span className="text-cyan-300">{stirrupNote}</span>
        </div>
      </div>
    </div>
  );
};

const BeamElevationCadSvg: React.FC<{
  design: BeamRebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointAxisLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
  storyOrder?: string[];
  params: ConcreteDesignParams;
  beamStyle?: Rc05BeamStyle;
  layers: CadLayerVisibility;
}> = ({
  design,
  continuousSpans,
  continuousJointSupports,
  continuousJointLabels,
  continuousJointAxisLabels,
  continuousJointWidthsCm,
  stackedElevationRows,
  storyOrder,
  params,
  beamStyle = 'girder',
  layers,
}) => {
  const fallbackSpans =
    continuousSpans && continuousSpans.length >= 2 ? continuousSpans : [design];
  const rows: BeamElevationRowData[] =
    stackedElevationRows && stackedElevationRows.length > 0
      ? stackedElevationRows
      : [
          {
            story: design.story,
            elevation: 0,
            isTopStory: isTopRoofStory(design.story, storyOrder),
            isActiveStory: true,
            spans: fallbackSpans,
            jointSupports: Array.from({ length: fallbackSpans.length + 1 }, (_, i) =>
              i === 0 || i === fallbackSpans.length
                ? true
                : Boolean(continuousJointSupports?.[i] ?? true)
            ),
            jointLabels: Array.from(
              { length: fallbackSpans.length + 1 },
              (_, i) => continuousJointLabels?.[i] ?? null
            ),
            jointAxisLabels: Array.from({ length: fallbackSpans.length + 1 }, (_, i) => {
              if (continuousJointAxisLabels?.[i]) return continuousJointAxisLabels[i];
              if (i < fallbackSpans.length && fallbackSpans[i].leftColAxisLabel) {
                return fallbackSpans[i].leftColAxisLabel!;
              }
              if (i > 0 && fallbackSpans[i - 1].rightColAxisLabel) {
                return fallbackSpans[i - 1].rightColAxisLabel!;
              }
              return null;
            }),
            jointWidthsCm: Array.from({ length: fallbackSpans.length + 1 }, (_, i) => {
              const defW = Math.max(50, Math.round((design.b * 1.25) / 5) * 5);
              if (continuousJointWidthsCm?.[i] && continuousJointWidthsCm[i] > 0) {
                return continuousJointWidthsCm[i];
              }
              if (i < fallbackSpans.length && fallbackSpans[i].leftColWidthCm) {
                return fallbackSpans[i].leftColWidthCm!;
              }
              if (i > 0 && fallbackSpans[i - 1].rightColWidthCm) {
                return fallbackSpans[i - 1].rightColWidthCm!;
              }
              return defW;
            }),
            leftContinues: fallbackSpans[0]?.leftContinues,
            rightContinues: fallbackSpans[fallbackSpans.length - 1]?.rightContinues,
          },
        ];

  const width = 880;
  const rowHeight = 236;
  const height = Math.max(252, rows.length * rowHeight + 18);
  const marginX = 28;
  const beamH = 44;
  const stubPx = 16;

  const getRowTotalCm = (row: BeamElevationRowData) => {
    const defW = Math.max(50, Math.round(((row.spans[0]?.b || design.b) * 1.25) / 5) * 5);
    const spCm = row.spans.reduce((a, s) => a + Math.max(s.lengthCm, 50), 0);
    let colCm = 0;
    for (let i = 0; i <= row.spans.length; i++) {
      const hasCol = i === 0 || i === row.spans.length ? true : Boolean(row.jointSupports[i] ?? true);
      if (!hasCol) continue;
      colCm += row.jointWidthsCm[i] && row.jointWidthsCm[i] > 0 ? row.jointWidthsCm[i] : defW;
    }
    return spCm + colCm;
  };
  const maxRealCm = Math.max(...rows.map(getRowTotalCm), 200);
  const scaleX = (width - marginX * 2) / Math.max(maxRealCm, 1);

  const renderZigzag = (x1: number, x2: number, y: number, key: string) => {
    const mid = (x1 + x2) / 2;
    const ext = 4.5;
    const hz = 3;
    const z = 3.5;
    return (
      <path
        key={key}
        d={`M ${x1 - ext} ${y} L ${mid - hz * 1.5} ${y} L ${mid - hz * 0.6} ${y - z} L ${mid + hz * 0.6} ${y + z} L ${mid + hz * 1.5} ${y} L ${x2 + ext} ${y}`}
        fill="none"
        stroke="#ffff00"
        strokeWidth="1.15"
      />
    );
  };

  const renderZigzagV = (x: number, y1: number, y2: number, key: string) => {
    const mid = (y1 + y2) / 2;
    const ext = 4;
    const hz = 2.8;
    const z = 3.4;
    return (
      <path
        key={key}
        d={`M ${x} ${y1 - ext} L ${x} ${mid - hz * 1.5} L ${x - z} ${mid - hz * 0.6} L ${x + z} ${mid + hz * 0.6} L ${x} ${mid + hz * 1.5} L ${x} ${y2 + ext}`}
        fill="none"
        stroke="#ff00ff"
        strokeWidth="1.2"
      />
    );
  };

  const renderLeader = (
    x: number,
    barYs: number[],
    labels: string[],
    dir: 'up' | 'down',
    edgeY: number,
    fs: number,
    key: string,
    align: 'right' | 'left' = 'right'
  ) => {
    const step = fs + 2;
    const sign = align === 'left' ? -1 : 1;
    const tickYs =
      dir === 'up'
        ? labels.map((_, i) => edgeY - 10 - (labels.length - 1 - i) * step)
        : labels.map((_, i) => edgeY + 12 + i * step);
    const startY = dir === 'up' ? Math.max(...barYs) : Math.min(...barYs);
    const endY = dir === 'up' ? Math.min(...tickYs) : Math.max(...tickYs);
    return (
      <g key={key}>
        <line x1={x} y1={startY} x2={x} y2={endY} stroke="#00ff00" strokeWidth="0.95" />
        {barYs.map((by, idx) => (
          <circle key={idx} cx={x} cy={by} r={1.6} fill="#00ff00" />
        ))}
        {labels.map((lbl, idx) => (
          <g key={idx}>
            <line
              x1={x}
              y1={tickYs[idx]}
              x2={x + sign * 7}
              y2={tickYs[idx]}
              stroke="#00ff00"
              strokeWidth="0.95"
            />
            <text
              x={x + sign * 9}
              y={tickYs[idx] + fs * 0.34}
              textAnchor={align === 'left' ? 'end' : 'start'}
              fill="#00ff00"
              fontSize={fs}
              fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
            >
              {lbl}
            </text>
          </g>
        ))}
      </g>
    );
  };

  const activeRow = rows.find((r) => r.isActiveStory) || rows[0];
  const headerSpans = activeRow.spans;
  const totalSpanCm = headerSpans.reduce((acc, s) => acc + Math.max(s.lengthCm, 50), 0);

  return (
    <div className="rounded-md bg-black border border-slate-800/90 p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-slate-200">
          {headerSpans.length >= 2
            ? `連續梁縱斷面配筋圖 (${headerSpans.length} 跨 · ${rows.length} 層) · ${headerSpans.map((s) => s.label).join(' — ')} (${totalSpanCm} cm)`
            : `梁縱斷面配筋圖 · ${formatStoryMemberLabel(design.story, design.label)} (${design.b}x${design.h}, ${design.lengthCm} cm)`}
        </span>
        <span className="text-[11px] font-mono text-slate-400">
          保護層 {params.cover} cm
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none bg-black">
        <rect x="0" y="0" width={width} height={height} fill="#000000" />

        {rows.map((row, rIdx) => {
          const nSpans = row.spans.length;
          const defW = Math.max(50, Math.round(((row.spans[0]?.b || design.b) * 1.25) / 5) * 5);
          const jSup = Array.from({ length: nSpans + 1 }, (_, i) =>
            i === 0 || i === nSpans ? true : Boolean(row.jointSupports[i] ?? true)
          );
          const jWPx = Array.from({ length: nSpans + 1 }, (_, i) => {
            if (!jSup[i]) return 0;
            const wCm = row.jointWidthsCm[i] && row.jointWidthsCm[i] > 0 ? row.jointWidthsCm[i] : defW;
            return Math.max(14, wCm * scaleX);
          });
          const totalDrawW =
            row.spans.reduce((a, s) => a + Math.max(s.lengthCm, 50) * scaleX, 0) +
            jWPx.reduce((a, w) => a + w, 0);
          const startX = (width - totalDrawW) / 2;
          const beamY = Math.round(rIdx * rowHeight + 76);

          const resolveSlope = (idx: number, which: 'lower' | 'upper'): number => {
            if (!jSup[idx]) return 0;
            const arr = which === 'lower' ? row.jointLowerSlopes : row.jointUpperSlopes;
            let raw = arr && arr[idx] !== undefined ? arr[idx] : 0;
            if (!raw && idx < nSpans) {
              raw =
                (which === 'lower'
                  ? row.spans[idx].leftColLowerSlope
                  : row.spans[idx].leftColUpperSlope) || 0;
            }
            if (!raw && idx > 0) {
              raw =
                (which === 'lower'
                  ? row.spans[idx - 1].rightColLowerSlope
                  : row.spans[idx - 1].rightColUpperSlope) || 0;
            }
            if (!raw || Math.abs(raw) < 0.015) return 0;
            const maxSafe = Math.min(1.1, (jWPx[idx] * 0.85) / Math.max(beamH, 32));
            return Math.max(-maxSafe, Math.min(maxSafe, raw));
          };
          const jLowerSlopes = Array.from({ length: nSpans + 1 }, (_, i) => resolveSlope(i, 'lower'));
          const jUpperSlopes = Array.from({ length: nSpans + 1 }, (_, i) => resolveSlope(i, 'upper'));

          const joints: Array<{ x: number; w: number; hasCol: boolean; sLo: number; sUp: number }> = [];
          const spanBoxes: Array<{ span: BeamRebarDesignResult; x: number; w: number; endCm: number; endPx: number }> = [];
          let cx = startX;
          for (let i = 0; i < nSpans; i++) {
            joints.push({ x: cx, w: jWPx[i], hasCol: jSup[i], sLo: jLowerSlopes[i], sUp: jUpperSlopes[i] });
            cx += jWPx[i];
            const sp = row.spans[i];
            const spLen = Math.max(sp.lengthCm, 50);
            const spW = spLen * scaleX;
            const endCm = computeBeamStirrupEndZoneCm(sp, params, beamStyle);
            const endPx = Math.min(spW * 0.46, endCm * scaleX);
            spanBoxes.push({ span: sp, x: cx, w: spW, endCm, endPx });
            cx += spW;
          }
          joints.push({
            x: cx,
            w: jWPx[nSpans],
            hasCol: true,
            sLo: jLowerSlopes[nSpans],
            sUp: jUpperSlopes[nSpans],
          });

          const getColGeom = (ci: number) => {
            const jg = joints[ci];
            const botY = beamY + beamH;
            const upY = beamY - stubPx;
            const loY = botY + stubPx;
            const botL = jg.x;
            const botR = jg.x + jg.w;
            const topL = botL - beamH * jg.sLo;
            const topR = botR - beamH * jg.sLo;
            const loStubL = botL + stubPx * jg.sLo;
            const loStubR = botR + stubPx * jg.sLo;
            const upStubL = topL + stubPx * jg.sUp;
            const upStubR = topR + stubPx * jg.sUp;
            return { botY, upY, loY, sLo: jg.sLo, sUp: jg.sUp, botL, botR, topL, topR, loStubL, loStubR, upStubL, upStubR };
          };

          const leftCol = joints[0];
          const rightCol = joints[nSpans];
          const leftCG = getColGeom(0);
          const rightCG = getColGeom(nSpans);
          const rowLeftCont = Boolean(row.leftContinues ?? row.spans[0]?.leftContinues);
          const rowRightCont = Boolean(row.rightContinues ?? row.spans[nSpans - 1]?.rightContinues);
          const contStub = Math.max(9, Math.min(13, Math.min(leftCol.w, rightCol.w) * 0.3));
          const leftContX = leftCol.x - contStub;
          const rightContX = rightCol.x + rightCol.w + contStub;
          const yTop1 = beamY + 5;
          const yTop2 = beamY + 9;
          const yBot1 = beamY + beamH - 5;
          const yBot2 = beamY + beamH - 9;

          const sL = leftCG.sLo;
          const sR = rightCG.sLo;
          const lenL = Math.hypot(sL, 1);
          const lenR = Math.hypot(sR, 1);
          const colLeftOuterX = (y: number) => leftCG.botL + (y - leftCG.botY) * sL;
          const colRightOuterX = (y: number) => rightCG.botR + (y - rightCG.botY) * sR;
          const baseInsetL = Math.max(3.5, Math.min(7, leftCol.w * 0.16));
          const baseInsetR = Math.max(3.5, Math.min(7, rightCol.w * 0.16));
          const topInsetL1 = Math.abs(sL) > 0.01 ? baseInsetL + 2.4 : baseInsetL;
          const topInsetL2 = topInsetL1 + 3.6;
          const botInsetL1 = topInsetL1 + 1.8;
          const botInsetL2 = botInsetL1 + 3.6;
          const topInsetR1 = Math.abs(sR) > 0.01 ? baseInsetR + 2.4 : baseInsetR;
          const topInsetR2 = topInsetR1 + 3.6;
          const botInsetR1 = topInsetR1 + 1.8;
          const botInsetR2 = botInsetR1 + 3.6;
          const hookDrop = 16;

          const buildLeftTopStart = (yBar: number, inset: number, dropY: number, r = 2.5) => {
            const hx = colLeftOuterX(yBar) + inset * lenL;
            return `M ${hx + dropY * sL} ${yBar + dropY} L ${hx + (r * sL) / lenL} ${yBar + r / lenL} Q ${hx} ${yBar} ${hx + r} ${yBar}`;
          };
          const buildRightTopEnd = (yBar: number, inset: number, dropY: number, r = 2.5) => {
            const hx = colRightOuterX(yBar) - inset * lenR;
            return `L ${hx - r} ${yBar} Q ${hx} ${yBar} ${hx + (r * sR) / lenR} ${yBar + r / lenR} L ${hx + dropY * sR} ${yBar + dropY}`;
          };
          const buildLeftBotStart = (yBar: number, inset: number, riseY: number, r = 2.5) => {
            const hx = colLeftOuterX(yBar) + inset * lenL;
            return `M ${hx - riseY * sL} ${yBar - riseY} L ${hx - (r * sL) / lenL} ${yBar - r / lenL} Q ${hx} ${yBar} ${hx + r} ${yBar}`;
          };
          const buildRightBotEnd = (yBar: number, inset: number, riseY: number, r = 2.5) => {
            const hx = colRightOuterX(yBar) - inset * lenR;
            return `L ${hx - r} ${yBar} Q ${hx} ${yBar} ${hx - (r * sR) / lenR} ${yBar - r / lenR} L ${hx - riseY * sR} ${yBar - riseY}`;
          };

          const cutoffPlans = computeGirderCutoffPlan(
            row.spans,
            jSup,
            params,
            {
              leftContinues: rowLeftCont,
              rightContinues: rowRightCont,
            },
            beamStyle
          );
          const allTopL2 = cutoffPlans.every((p) => p.leftHasTopL2 && p.midHasTopLayer2 && p.rightHasTopL2);
          const allBotL2 = cutoffPlans.every((p) => p.leftHasBotL2 && p.midHasBotLayer2 && p.rightHasBotL2);
          const renderHook = (xCut: number, yBar: number, dxSign: 1 | -1, dySign: 1 | -1, k: string) => (
            <path
              key={k}
              strokeWidth="1.15"
              d={`M ${xCut} ${yBar} Q ${xCut + dxSign * 4.5} ${yBar} ${xCut + dxSign * 8} ${yBar + dySign * 4}`}
            />
          );
          const anyBotCut = cutoffPlans.some(
            (p) => p.hasLeftBotMidCut || p.hasRightBotMidCut || p.hasLeftBotEndCut || p.hasRightBotEndCut
          );

          return (
            <g key={`classic-row-${row.story}-${rIdx}`}>
              {/* Column Structural Grid Axis Bubbles (X1..Xn / Y1..Ym) */}
              {layers.text &&
                joints.map((jg, ci) => {
                  if (!jg.hasCol) return null;
                  const axisLbl =
                    row.jointAxisLabels?.[ci] ??
                    (ci < nSpans ? row.spans[ci].leftColAxisLabel : null) ??
                    (ci > 0 ? row.spans[ci - 1].rightColAxisLabel : null) ??
                    null;
                  if (!axisLbl) return null;
                  const cg = getColGeom(ci);
                  const axisCx = !row.isTopStory ? (cg.upStubL + cg.upStubR) / 2 : (cg.topL + cg.topR) / 2;
                  const bubbleR = 10;
                  const bubbleCy = beamY - 56;
                  const lineBotY = !row.isTopStory ? cg.upY : beamY;
                  const isComp = axisLbl.includes('/') || axisLbl.length > 3;
                  const pillW = isComp ? Math.max(26, axisLbl.length * 6.2 + 8) : 20;
                  return (
                    <g key={`cax-${ci}`}>
                      <line
                        x1={axisCx}
                        y1={bubbleCy + bubbleR}
                        x2={axisCx}
                        y2={lineBotY}
                        stroke="#00ffff"
                        strokeOpacity={0.5}
                        strokeWidth="0.8"
                        strokeDasharray="5 2.5 1.2 2.5"
                      />
                      {isComp ? (
                        <rect
                          x={axisCx - pillW / 2}
                          y={bubbleCy - bubbleR}
                          width={pillW}
                          height={bubbleR * 2}
                          rx={bubbleR}
                          fill="#000000"
                          stroke="#00ffff"
                          strokeWidth="1.1"
                        />
                      ) : (
                        <circle
                          cx={axisCx}
                          cy={bubbleCy}
                          r={bubbleR}
                          fill="#000000"
                          stroke="#00ffff"
                          strokeWidth="1.1"
                        />
                      )}
                      <text
                        x={axisCx}
                        y={bubbleCy + 3.5}
                        textAnchor="middle"
                        fill="#00ffff"
                        fontSize={isComp ? '8.5' : '9.5'}
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {axisLbl}
                      </text>
                    </g>
                  );
                })}

              {/* Yellow Columns (with true slanted geometry when inclined) */}
              {layers.conc && (
                <g stroke="#ffff00" fill="none" strokeWidth="1.15">
                  {joints.map((jg, ci) => {
                    if (!jg.hasCol) return null;
                    const isFirst = ci === 0;
                    const isLast = ci === nSpans;
                    const cg = getColGeom(ci);
                    return (
                      <g key={`cc-${ci}`}>
                        {!row.isTopStory && (
                          <>
                            <line x1={cg.upStubL} y1={cg.upY} x2={cg.topL} y2={beamY} />
                            <line x1={cg.upStubR} y1={cg.upY} x2={cg.topR} y2={beamY} />
                            {renderZigzag(cg.upStubL, cg.upStubR, cg.upY, `zu-${ci}`)}
                          </>
                        )}
                        <line x1={cg.botL} y1={cg.botY} x2={cg.loStubL} y2={cg.loY} />
                        <line x1={cg.botR} y1={cg.botY} x2={cg.loStubR} y2={cg.loY} />
                        {renderZigzag(cg.loStubL, cg.loStubR, cg.loY, `zl-${ci}`)}
                        {isFirst && !rowLeftCont && (
                          <line x1={cg.topL} y1={beamY} x2={cg.botL} y2={cg.botY} />
                        )}
                        {isLast && !rowRightCont && (
                          <line x1={cg.topR} y1={beamY} x2={cg.botR} y2={cg.botY} />
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Magenta Beam Top & Bottom Concrete Lines + Continuing Break Lines */}
              {layers.conc && (
                <g stroke="#ff00ff" fill="none" strokeWidth="1.2">
                  {row.isTopStory ? (
                    <line
                      x1={rowLeftCont ? leftContX : leftCG.topL}
                      y1={beamY}
                      x2={rowRightCont ? rightContX : rightCG.topR}
                      y2={beamY}
                    />
                  ) : (
                    <>
                      {spanBoxes.map((sb, si) => {
                        const lTopX = joints[si].hasCol ? getColGeom(si).topR : sb.x;
                        const rTopX = joints[si + 1].hasCol ? getColGeom(si + 1).topL : sb.x + sb.w;
                        return <line key={`mt-${si}`} x1={lTopX} y1={beamY} x2={rTopX} y2={beamY} />;
                      })}
                      {rowLeftCont && <line x1={leftContX} y1={beamY} x2={leftCG.topL} y2={beamY} />}
                      {rowRightCont && (
                        <line x1={rightCG.topR} y1={beamY} x2={rightContX} y2={beamY} />
                      )}
                    </>
                  )}
                  {spanBoxes.map((sb, si) => (
                    <line
                      key={`mb-${si}`}
                      x1={sb.x}
                      y1={beamY + beamH}
                      x2={sb.x + sb.w}
                      y2={beamY + beamH}
                    />
                  ))}
                  {rowLeftCont && (
                    <>
                      <line x1={leftContX} y1={beamY + beamH} x2={leftCG.botL} y2={beamY + beamH} />
                      {renderZigzagV(leftContX, beamY, beamY + beamH, `zvl-${rIdx}`)}
                    </>
                  )}
                  {rowRightCont && (
                    <>
                      <line
                        x1={rightCG.botR}
                        y1={beamY + beamH}
                        x2={rightContX}
                        y2={beamY + beamH}
                      />
                      {renderZigzagV(rightContX, beamY, beamY + beamH, `zvr-${rIdx}`)}
                    </>
                  )}
                </g>
              )}

              {/* Red Longitudinal Rebars + Slanted/90° Hooks + Curved Cutoff Hooks + Physical Layer 2 */}
              {layers.main && (
                <g stroke="#ff0000" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  {/* Top Layer 1 */}
                  <path
                    strokeWidth="1.25"
                    d={`${
                      rowLeftCont
                        ? `M ${leftContX} ${yTop1}`
                        : buildLeftTopStart(yTop1, topInsetL1, hookDrop, 2.5)
                    } ${
                      rowRightCont
                        ? `L ${rightContX} ${yTop1}`
                        : buildRightTopEnd(yTop1, topInsetR1, hookDrop, 2.5)
                    }`}
                  />
                  {/* Bottom Layer 1 */}
                  <path
                    strokeWidth="1.25"
                    d={`${
                      rowLeftCont
                        ? `M ${leftContX} ${yBot1}`
                        : buildLeftBotStart(yBot1, botInsetL1, hookDrop, 2.5)
                    } ${
                      rowRightCont
                        ? `L ${rightContX} ${yBot1}`
                        : buildRightBotEnd(yBot1, botInsetR1, hookDrop, 2.5)
                    }`}
                  />
                  {/* Curved L1 hooks & physical Layer 2 bars per span */}
                  {spanBoxes.map((sb, si) => {
                    const plan = cutoffPlans[si];
                    const tlPx = sb.w * Math.min(Math.max(plan.topLeftCutCm / plan.lnCm, 0.12), 0.44);
                    const trPx = sb.w * Math.min(Math.max(plan.topRightCutCm / plan.lnCm, 0.12), 0.44);
                    const belPx = sb.w * Math.min(Math.max(plan.botEndLeftCutCm / plan.lnCm, 0.10), 0.44);
                    const berPx = sb.w * Math.min(Math.max(plan.botEndRightCutCm / plan.lnCm, 0.10), 0.44);
                    const bmlPx = sb.w * Math.min(Math.max(plan.botMidLeftCutFromColCm / plan.lnCm, 0.10), 0.30);
                    const bmrPx = sb.w * Math.min(Math.max(plan.botMidRightCutFromColCm / plan.lnCm, 0.10), 0.30);
                    return (
                      <g key={`c-hooks-${si}`}>
                        {plan.hasLeftTopL1Hook && renderHook(sb.x + tlPx, yTop1, 1, 1, `htl-${si}`)}
                        {plan.hasRightTopL1Hook && renderHook(sb.x + sb.w - trPx, yTop1, -1, 1, `htr-${si}`)}
                        {plan.hasLeftBotEndL1Hook && renderHook(sb.x + belPx, yBot1, 1, -1, `hbel-${si}`)}
                        {plan.hasRightBotEndL1Hook && renderHook(sb.x + sb.w - berPx, yBot1, -1, -1, `hber-${si}`)}
                        {plan.hasLeftBotMidL1Hook && renderHook(sb.x + bmlPx, yBot1, -1, -1, `hbml-${si}`)}
                        {plan.hasRightBotMidL1Hook && renderHook(sb.x + sb.w - bmrPx, yBot1, 1, -1, `hbmr-${si}`)}
                        {/* Physical Top L2 */}
                        {(allTopL2 || plan.midHasTopLayer2) && (
                          <path
                            strokeWidth="1.15"
                            d={`${
                              si === 0 && !rowLeftCont
                                ? buildLeftTopStart(yTop2, topInsetL2, hookDrop - 3, 2.0)
                                : `M ${si === 0 ? leftContX : sb.x} ${yTop2}`
                            } ${
                              si === nSpans - 1 && !rowRightCont
                                ? buildRightTopEnd(yTop2, topInsetR2, hookDrop - 3, 2.0)
                                : `L ${si === nSpans - 1 ? rightContX : sb.x + sb.w} ${yTop2}`
                            }`}
                          />
                        )}
                        {!allTopL2 && !plan.midHasTopLayer2 && plan.leftHasTopL2 && (
                          <path
                            strokeWidth="1.15"
                            d={`${
                              si === 0 && !rowLeftCont
                                ? buildLeftTopStart(yTop2, topInsetL2, hookDrop - 3, 2.0)
                                : `M ${si === 0 ? leftContX : sb.x} ${yTop2}`
                            } L ${plan.hasLeftTopCut ? sb.x + tlPx : sb.x + sb.w} ${yTop2}`}
                          />
                        )}
                        {!allTopL2 && !plan.midHasTopLayer2 && plan.rightHasTopL2 && (
                          <path
                            strokeWidth="1.15"
                            d={`M ${plan.hasRightTopCut ? sb.x + sb.w - trPx : sb.x} ${yTop2} ${
                              si === nSpans - 1 && !rowRightCont
                                ? buildRightTopEnd(yTop2, topInsetR2, hookDrop - 3, 2.0)
                                : `L ${si === nSpans - 1 ? rightContX : sb.x + sb.w} ${yTop2}`
                            }`}
                          />
                        )}
                        {/* Physical Bot L2 */}
                        {(allBotL2 || plan.midHasBotLayer2) && (
                          <path
                            strokeWidth="1.15"
                            d={`${
                              !plan.hasLeftBotMidCut && plan.leftHasBotL2 && si === 0 && !rowLeftCont
                                ? buildLeftBotStart(yBot2, botInsetL2, hookDrop - 3, 2.0)
                                : `M ${
                                    !plan.leftHasBotL2 && plan.hasLeftBotMidCut
                                      ? sb.x + bmlPx
                                      : si === 0
                                        ? rowLeftCont
                                          ? leftContX
                                          : colLeftOuterX(yBot2) + botInsetL2 * lenL
                                        : sb.x
                                  } ${yBot2}`
                            } ${
                              !plan.hasRightBotMidCut && plan.rightHasBotL2 && si === nSpans - 1 && !rowRightCont
                                ? buildRightBotEnd(yBot2, botInsetR2, hookDrop - 3, 2.0)
                                : `L ${
                                    !plan.rightHasBotL2 && plan.hasRightBotMidCut
                                      ? sb.x + sb.w - bmrPx
                                      : si === nSpans - 1
                                        ? rowRightCont
                                          ? rightContX
                                          : colRightOuterX(yBot2) - botInsetR2 * lenR
                                        : sb.x + sb.w
                                  } ${yBot2}`
                            }`}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Green Cutoff Dimensions */}
              {(layers.dim || layers.text) &&
                spanBoxes.map((sb, si) => {
                  const plan = cutoffPlans[si];
                  const tlPx = sb.w * Math.min(Math.max(plan.topLeftCutCm / plan.lnCm, 0.12), 0.44);
                  const trPx = sb.w * Math.min(Math.max(plan.topRightCutCm / plan.lnCm, 0.12), 0.44);
                  const belPx = sb.w * Math.min(Math.max(plan.botEndLeftCutCm / plan.lnCm, 0.10), 0.44);
                  const berPx = sb.w * Math.min(Math.max(plan.botEndRightCutCm / plan.lnCm, 0.10), 0.44);
                  const bmlPx = sb.w * Math.min(Math.max(plan.botMidLeftCutFromColCm / plan.lnCm, 0.10), 0.30);
                  const bmrPx = sb.w * Math.min(Math.max(plan.botMidRightCutFromColCm / plan.lnCm, 0.10), 0.30);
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
                  const yTD = beamY - (maxTopRows >= 2 ? 35 : 25);
                  const yBD = beamY + beamH + (maxBotRows >= 2 ? 37 : 27);
                  const drawDim = (xa: number, xb: number, yD: number, isTop: boolean, val: number, k: string) => (
                    <g key={k}>
                      <line x1={xa} y1={yD + (isTop ? 7 : -7)} x2={xa} y2={yD + (isTop ? -2 : 2)} stroke="#00ff00" strokeWidth="0.75" />
                      <line x1={xb} y1={yD + (isTop ? 7 : -7)} x2={xb} y2={yD + (isTop ? -2 : 2)} stroke="#00ff00" strokeWidth="0.75" />
                      <line x1={xa - 2} y1={yD} x2={xb + 2} y2={yD} stroke="#00ff00" strokeWidth="0.8" />
                      <line x1={xa - 2.2} y1={yD + 2.2} x2={xa + 2.2} y2={yD - 2.2} stroke="#00ff00" strokeWidth="1.0" />
                      <line x1={xb - 2.2} y1={yD + 2.2} x2={xb + 2.2} y2={yD - 2.2} stroke="#00ff00" strokeWidth="1.0" />
                      <text
                        x={(xa + xb) / 2}
                        y={yD - 2.5}
                        textAnchor="middle"
                        fill="#00ff00"
                        fontSize={8.5}
                        fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                      >
                        {val}
                      </text>
                    </g>
                  );
                  return (
                    <g key={`cdim-${si}`}>
                      {plan.hasLeftTopCut && drawDim(sb.x, sb.x + tlPx, yTD, true, plan.topLeftCutCm, `dtl-${si}`)}
                      {plan.hasRightTopCut && drawDim(sb.x + sb.w - trPx, sb.x + sb.w, yTD, true, plan.topRightCutCm, `dtr-${si}`)}
                      {plan.hasLeftBotEndCut && drawDim(sb.x, sb.x + belPx, yBD, false, plan.botEndLeftCutCm, `dbel-${si}`)}
                      {plan.hasRightBotEndCut && drawDim(sb.x + sb.w - berPx, sb.x + sb.w, yBD, false, plan.botEndRightCutCm, `dber-${si}`)}
                      {plan.hasLeftBotMidCut && drawDim(sb.x, sb.x + bmlPx, yBD, false, plan.botMidLeftCutFromColCm, `dbml-${si}`)}
                      {plan.hasRightBotMidCut && drawDim(sb.x + sb.w - bmrPx, sb.x + sb.w, yBD, false, plan.botMidRightCutFromColCm, `dbmr-${si}`)}
                    </g>
                  );
                })}

              {/* Green 3-Zone Stirrup Dividers & Inline Dot-Ended Callouts */}
              {layers.stirrup &&
                spanBoxes.map((sb, si) => {
                  // First closed hoop strictly <= 5 cm from support face (規範 18.6.4.4)
                  const firstOffsetCm = Math.min(5, sb.span.firstStirrupOffsetCm ?? 5);
                  const firstHoopPx = Math.min(sb.endPx * 0.25, Math.max(1.5, firstOffsetCm * scaleX));
                  const x0 = sb.x + firstHoopPx;
                  const x1 = sb.x + sb.endPx;
                  const x2 = sb.x + sb.w - sb.endPx;
                  const x3 = sb.x + sb.w - firstHoopPx;
                  const yMid = beamY + beamH / 2;
                  const dM = sb.span.stirrupBar.metricName;
                  const sL = Math.max(1, sb.span.stirrupSpacingLeftCm ?? sb.span.stirrupSpacingEndCm);
                  const sR = Math.max(1, sb.span.stirrupSpacingRightCm ?? sb.span.stirrupSpacingEndCm);
                  const sM = Math.max(1, sb.span.stirrupSpacingMidCm);
                  const nL = Math.max(1, Math.ceil(Math.max(0, sb.endCm - firstOffsetCm) / sL) + 1);
                  const nR = Math.max(1, Math.ceil(Math.max(0, sb.endCm - firstOffsetCm) / sR) + 1);
                  const zones = [
                    { xa: x0, xb: x1, lbl: `${nL}-${dM}@${sL}` },
                    { xa: x1, xb: x2, lbl: `${dM}@${sM}` },
                    { xa: x2, xb: x3, lbl: `${nR}-${dM}@${sR}` },
                  ];
                  return (
                    <g key={`cst-${si}`}>
                      {[x0, x1, x2, x3].map((dx, di) => (
                        <g key={di}>
                          <line x1={dx} y1={yTop1} x2={dx} y2={yBot1} stroke="#00ff00" strokeWidth="0.9" />
                          <line x1={dx - 2.4} y1={yMid + 2.4} x2={dx + 2.4} y2={yMid - 2.4} stroke="#00ff00" strokeWidth="1.05" />
                        </g>
                      ))}
                      {(layers.dim || layers.stirrup) && (
                        <line x1={x0} y1={yMid} x2={x3} y2={yMid} stroke="#00ff00" strokeWidth="0.85" />
                      )}
                      {layers.text &&
                        zones.map((z, zi) => {
                          const zw = z.xb - z.xa;
                          if (zw < 16) return null;
                          const fs = Math.min(10.5, Math.max(7, (zw - 8) / (z.lbl.length * 0.6)));
                          const mw = Math.min(zw - 6, z.lbl.length * fs * 0.56 + 4);
                          const midX = (z.xa + z.xb) / 2;
                          return (
                            <g key={zi}>
                              {mw > 4 && (
                                <rect
                                  x={midX - mw / 2}
                                  y={yMid - fs * 0.6}
                                  width={mw}
                                  height={fs * 1.2}
                                  fill="#000000"
                                />
                              )}
                              <text
                                x={midX}
                                y={yMid + fs * 0.34}
                                textAnchor="middle"
                                fill="#00ff00"
                                fontSize={fs}
                                fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                              >
                                {z.lbl}
                              </text>
                            </g>
                          );
                        })}
                    </g>
                  );
                })}

              {/* Green Rebar Leader Flags + Cyan Underlined Span Title */}
              {layers.text &&
                spanBoxes.map((sb, si) => {
                  const plan = cutoffPlans[si];
                  const topL = plan.topLeftLabels;
                  const topM = plan.topMidLabels;
                  const topR = plan.topRightLabels;
                  const botL = plan.botLeftLabels;
                  const botM = plan.botMidLabels;
                  const botR = plan.botRightLabels;
                  const fs = sb.w < 160 ? 8.5 : 10.2;
                  const titleText = `${formatStoryMemberLabel(sb.span.story, sb.span.label)} (${sb.span.b}x${sb.span.h})`;
                  const titleFs = sb.w < 140 ? 10.5 : 13.5;
                  const titleCx = sb.x + sb.w / 2;
                  const titleY = beamY + beamH + stubPx + (anyBotCut ? 42 : 32);
                  const titleW = Math.min(sb.w * 0.92, titleText.length * titleFs * 0.54 + 8);
                  const leftX = sb.x + Math.max(8, Math.min(sb.endPx * 0.22, sb.w * 0.06));
                  const midX = sb.x + sb.w * 0.46;
                  const rightX = sb.x + sb.w - Math.max(8, Math.min(sb.endPx * 0.22, sb.w * 0.06));
                  return (
                    <g key={`cfl-${si}`}>
                      {plan.topUniform ? (
                        renderLeader(
                          midX,
                          plan.midHasTopLayer2 || allTopL2 ? [yTop1, yTop2] : [yTop1],
                          topM,
                          'up',
                          beamY,
                          fs,
                          `tu-${si}`
                        )
                      ) : (
                        <>
                          {renderLeader(
                            leftX,
                            plan.leftHasTopL2 || allTopL2 ? [yTop1, yTop2] : [yTop1],
                            topL,
                            'up',
                            beamY,
                            Math.min(fs, 9.5),
                            `tl-${si}`,
                            'right'
                          )}
                          {renderLeader(
                            midX,
                            plan.midHasTopLayer2 || allTopL2 ? [yTop1, yTop2] : [yTop1],
                            topM,
                            'up',
                            beamY,
                            Math.min(fs, 9.5),
                            `tm-${si}`,
                            'right'
                          )}
                          {sb.w >= 130 &&
                            renderLeader(
                              rightX,
                              plan.rightHasTopL2 || allTopL2 ? [yTop1, yTop2] : [yTop1],
                              topR,
                              'up',
                              beamY,
                              Math.min(fs, 9.5),
                              `tr-${si}`,
                              'left'
                            )}
                        </>
                      )}
                      {plan.botUniform ? (
                        renderLeader(
                          midX,
                          plan.midHasBotLayer2 || allBotL2 ? [yBot1, yBot2] : [yBot1],
                          botM,
                          'down',
                          beamY + beamH,
                          fs,
                          `bm-${si}`
                        )
                      ) : (
                        <>
                          {renderLeader(
                            leftX,
                            plan.leftHasBotL2 || allBotL2 ? [yBot1, yBot2] : [yBot1],
                            botL,
                            'down',
                            beamY + beamH,
                            Math.min(fs, 9.5),
                            `bl-${si}`,
                            'right'
                          )}
                          {renderLeader(
                            midX,
                            plan.midHasBotLayer2 || allBotL2 ? [yBot1, yBot2] : [yBot1],
                            botM,
                            'down',
                            beamY + beamH,
                            Math.min(fs, 9.5),
                            `bm-${si}`,
                            'right'
                          )}
                          {sb.w >= 130 &&
                            renderLeader(
                              rightX,
                              plan.rightHasBotL2 || allBotL2 ? [yBot1, yBot2] : [yBot1],
                              botR,
                              'down',
                              beamY + beamH,
                              Math.min(fs, 9.5),
                              `br-${si}`,
                              'left'
                            )}
                        </>
                      )}
                      <text
                        x={titleCx}
                        y={titleY}
                        textAnchor="middle"
                        fill="#00ffff"
                        fontSize={titleFs}
                        fontFamily="'Times New Roman', 'Noto Serif TC', Georgia, serif"
                      >
                        {titleText}
                      </text>
                      <line
                        x1={titleCx - titleW / 2}
                        y1={titleY + 3.5}
                        x2={titleCx + titleW / 2}
                        y2={titleY + 3.5}
                        stroke="#00ffff"
                        strokeWidth="1.05"
                      />
                    </g>
                  );
                })}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const ColumnCadSheet: React.FC<{
  design: ColumnRebarDesignResult;
  params: ConcreteDesignParams;
  layers: CadLayerVisibility;
}> = ({ design, params, layers }) => {
  // 1. Cross-Section SVG geometry (End-zone lo & Mid-zone non-confined)
  const midStirrup = getColumnMidZoneStirrup(design);
  const maxDim = Math.max(design.b, design.h, 60);
  const scale = 148 / maxDim;
  const drawW = design.b * scale;
  const drawH = design.h * scale;
  const pad = 38;
  const svgW = drawW + pad * 2;
  const svgH = drawH + pad * 2;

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

  const barR = Math.max(2.6, (design.mainBar.db / 2) * scale);
  const sectionZones = [
    {
      key: 'end',
      badge: '剖面 A-A · 端部 (圍束區)',
      badgeClass: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
      topText: `lo=${design.loCm}cm · ${design.stirrupBar.size}@${design.stirrupSpacingEndCm}cm (${design.legsX}×${design.legsY}肢)`,
      outerPath: primitivesToSvgPath(colSteelEnd.outerHoop, pad, pad, design.h, scale),
      tiesPath:
        colSteelEnd.crossties.length > 0
          ? primitivesToSvgPath(colSteelEnd.crossties, pad, pad, design.h, scale)
          : '',
    },
    {
      key: 'mid',
      badge: '剖面 B-B · 中央 (非圍束區)',
      badgeClass: 'text-sky-300 border-sky-500/30 bg-sky-500/10',
      topText: `中央區 · ${midStirrup.stirrupBar.size}@${midStirrup.spacingCm}cm (${midStirrup.legsX}×${midStirrup.legsY}肢)`,
      outerPath: primitivesToSvgPath(colSteelMid.outerHoop, pad, pad, design.h, scale),
      tiesPath:
        colSteelMid.crossties.length > 0
          ? primitivesToSvgPath(colSteelMid.crossties, pad, pad, design.h, scale)
          : '',
    },
  ];

  // 2. P-M Interaction SVG geometry
  const pmW = 340;
  const pmH = 260;
  const pmPadL = 52;
  const pmPadR = 20;
  const pmPadT = 22;
  const pmPadB = 34;
  const pmPlotW = pmW - pmPadL - pmPadR;
  const pmPlotH = pmH - pmPadT - pmPadB;

  const maxM = Math.max(...design.pmCurve.map((p) => p.phiMnKnm), design.muKnm, 100) * 1.15;
  const maxP = Math.max(...design.pmCurve.map((p) => p.phiPnKn), design.puKn, 200) * 1.12;
  const minP = Math.min(...design.pmCurve.map((p) => p.phiPnKn), 0) * 1.1;

  const toPmX = (m: number) => pmPadL + (Math.max(0, m) / maxM) * pmPlotW;
  const toPmY = (p: number) => pmPadT + ((maxP - p) / Math.max(maxP - minP, 1)) * pmPlotH;

  const pmPath = design.pmCurve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toPmX(pt.phiMnKnm).toFixed(1)} ${toPmY(pt.phiPnKn).toFixed(1)}`)
    .join(' ');
  const zeroPY = toPmY(0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Column Cross-Section CAD Drawing */}
      <div className="rounded-md bg-[#070b12] border border-slate-800/90 p-4 flex flex-col items-center">
        <div className="w-full flex items-center justify-between mb-2 gap-2">
          <span className="text-xs font-semibold text-slate-200">
            柱斷面配筋詳圖 · {design.label} ({design.sectionLabel} · X({design.localAxisX ?? 'z'})/Y({design.localAxisY ?? 'y'}) β={Number((design.betaAngleDeg ?? 0).toFixed(1))}°)
          </span>
          <span className="text-[11px] font-mono text-sky-300 shrink-0">
            {design.totalBars}-{design.mainBar.size} (ρ={(design.rhoG * 100).toFixed(2)}%)
          </span>
        </div>

        <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
          {sectionZones.map((zone) => (
            <div
              key={zone.key}
              className="rounded border border-slate-800/80 bg-[#05080f] p-2.5 flex flex-col items-center"
            >
              <span
                className={`text-[10.5px] font-semibold px-2 py-0.5 rounded border mb-1.5 ${zone.badgeClass}`}
              >
                {zone.badge}
              </span>
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[210px] h-auto select-none">
                {layers.conc && (
                  <rect
                    x={pad}
                    y={pad}
                    width={drawW}
                    height={drawH}
                    fill="#0f172a"
                    fillOpacity="0.7"
                    stroke="#e2e8f0"
                    strokeWidth="0.85"
                  />
                )}

                {layers.stirrup && (
                  <g stroke="#22c55e" fill="none" strokeLinecap="round" strokeLinejoin="round">
                    {/* Outer closed seismic hoop with dual 135° hooks */}
                    <path d={zone.outerPath} strokeWidth="0.75" />
                    {/* Interior alternating 135°/90° crossties engaging exact longitudinal bars */}
                    {zone.tiesPath && <path d={zone.tiesPath} strokeWidth="0.65" />}
                  </g>
                )}

                {layers.main && (
                  <g>
                    {design.barCoords.map((pt, idx) => (
                      <circle
                        key={idx}
                        cx={pad + pt.x * scale}
                        cy={pad + (design.h - pt.y) * scale}
                        r={barR}
                        fill="#22d3ee"
                        stroke="none"
                      />
                    ))}
                  </g>
                )}

                {layers.dim && (
                  <g stroke="#facc15" strokeWidth="0.6">
                    <line x1={pad} y1={pad + drawH + 14} x2={pad + drawW} y2={pad + drawH + 14} />
                    <line x1={pad} y1={pad + drawH + 4} x2={pad} y2={pad + drawH + 18} />
                    <line x1={pad + drawW} y1={pad + drawH + 4} x2={pad + drawW} y2={pad + drawH + 18} />

                    <line x1={pad - 14} y1={pad} x2={pad - 14} y2={pad + drawH} />
                    <line x1={pad - 18} y1={pad} x2={pad - 4} y2={pad} />
                    <line x1={pad - 18} y1={pad + drawH} x2={pad - 4} y2={pad + drawH} />
                  </g>
                )}

                {layers.text && (
                  <g fontFamily="JetBrains Mono, monospace" fontSize="9.5">
                    <text x={pad + drawW / 2} y={pad + drawH + 28} textAnchor="middle" fill="#facc15">
                      b = {design.b} cm [X:{design.localAxisX ?? 'z'}]
                    </text>
                    <text x={pad - 18} y={pad + drawH / 2 + 3} textAnchor="end" fill="#facc15">
                      {design.h} ({design.localAxisY ?? 'y'})
                    </text>
                    <text x={pad + drawW / 2} y={pad - 10} textAnchor="middle" fill="#22c55e" fontSize="8.8">
                      {zone.topText}
                    </text>
                  </g>
                )}
              </svg>
            </div>
          ))}
        </div>

        <div className="w-full mt-2 pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-slate-400">
          <div>
            配置主筋：
            <span className="text-slate-100">
              {design.totalBars}-{design.mainBar.size}
              {design.innerBarCount && design.innerBarCount > 0
                ? ` (雙排 外${design.totalBars - design.innerBarCount}+內${design.innerBarCount})`
                : ''}{' '}
              ({design.astProvided} cm²)
            </span>
          </div>
          <div>
            橫向支撐 hx：
            <span className="text-emerald-400">
              端 {design.clause1845?.hasHxEnd === false ? '無(僅外箍筋)' : `${design.hxCm}cm`} / 中{' '}
              {design.clause1845?.hasHxMid === false ? '無(僅外箍筋)' : `${midStirrup.hxCm}cm`}
              {design.clause1845 ? ` (§${design.clause1845.lateralSupportClause})` : ''}
            </span>
          </div>
          {design.clause1845 && (
            <div className="col-span-2 text-slate-300">
              外排主筋中心距 / 淨間距：
              <span className="text-cyan-300">
                X 向 {design.clause1845.xFace.adjacentCtcCm} / {design.clause1845.xFace.adjacentClearCm} cm
              </span>
              {' · '}
              <span className="text-cyan-300">
                Y 向 {design.clause1845.yFace.adjacentCtcCm} / {design.clause1845.yFace.adjacentClearCm} cm
              </span>
            </div>
          )}
          <div>
            端區圍束：
            <span className="text-amber-300">
              {design.stirrupBar.size}@{design.stirrupSpacingEndCm}cm ({design.legsX}×{design.legsY}肢 · lo={design.loCm}cm)
            </span>
          </div>
          <div>
            中央非圍束：
            <span className="text-sky-300">
              {midStirrup.stirrupBar.size}@{midStirrup.spacingCm}cm ({midStirrup.legsX}×{midStirrup.legsY}肢)
            </span>
          </div>
        </div>
      </div>

      {/* P-M Axial-Moment Interaction Curve */}
      <div className="rounded-md bg-[#070b12] border border-slate-800/90 p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-200">
            柱 P-M 設計強度互制曲線 (φPn - φMn)
          </span>
          <span
            className={`text-xs font-mono font-semibold tabular-nums ${
              design.pmUtilization > 1 ? 'text-red-400' : 'text-emerald-400'
            }`}
          >
            D/C = {design.pmUtilization.toFixed(3)}
          </span>
        </div>

        <svg viewBox={`0 0 ${pmW} ${pmH}`} className="w-full h-auto select-none">
          {/* Axes */}
          <line x1={pmPadL} y1={pmPadT} x2={pmPadL} y2={pmH - pmPadB} stroke="#475569" strokeWidth="1.2" />
          <line x1={pmPadL} y1={zeroPY} x2={pmW - pmPadR} y2={zeroPY} stroke="#475569" strokeWidth="1.2" />

          {/* Grid ticks */}
          {[0.25, 0.5, 0.75, 1.0].map((t, idx) => (
            <g key={idx}>
              <line
                x1={pmPadL + t * pmPlotW}
                y1={pmPadT}
                x2={pmPadL + t * pmPlotW}
                y2={pmH - pmPadB}
                stroke="#1e293b"
                strokeWidth="0.9"
              />
              <text
                x={pmPadL + t * pmPlotW}
                y={pmH - 12}
                textAnchor="middle"
                fill="#64748b"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {(maxM * t).toFixed(0)}
              </text>
            </g>
          ))}

          {/* P axis labels */}
          <text x={pmPadL - 6} y={pmPadT + 4} textAnchor="end" fill="#64748b" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
            {maxP.toFixed(0)}
          </text>
          <text x={pmPadL - 6} y={zeroPY + 3} textAnchor="end" fill="#94a3b8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
            0
          </text>
          <text x={pmPadL - 6} y={pmH - pmPadB} textAnchor="end" fill="#64748b" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
            {minP.toFixed(0)}
          </text>

          {/* Interaction Envelope */}
          <path d={pmPath} fill="#38bdf8" fillOpacity="0.12" stroke="#38bdf8" strokeWidth="2" />

          {/* Demand Point (Mu, Pu) */}
          <line
            x1={toPmX(0)}
            y1={toPmY(0)}
            x2={toPmX(design.muKnm)}
            y2={toPmY(design.puKn)}
            stroke={design.pmUtilization > 1 ? '#ef4444' : '#f59e0b'}
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
          <circle
            cx={toPmX(design.muKnm)}
            cy={toPmY(design.puKn)}
            r="4.5"
            fill={design.pmUtilization > 1 ? '#ef4444' : '#10b981'}
            stroke="#f8fafc"
            strokeWidth="1.5"
          />
          <text
            x={Math.min(pmW - 85, toPmX(design.muKnm) + 8)}
            y={Math.max(pmPadT + 14, toPmY(design.puKn) - 6)}
            fill="#f8fafc"
            fontSize="9.5"
            fontFamily="JetBrains Mono, monospace"
          >
            ({design.muKnm.toFixed(0)}, {design.puKn.toFixed(0)})
          </text>

          <text x={pmW - pmPadR} y={pmH - 2} textAnchor="end" fill="#94a3b8" fontSize="9.5">
            φMn (kN·m)
          </text>
          <text x={pmPadL + 4} y={pmPadT - 7} textAnchor="start" fill="#94a3b8" fontSize="9.5">
            φPn (kN)
          </text>
        </svg>

        <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
          <span>設計需求：Pu = {design.puKn} kN · Mu = {design.muKnm} kN·m</span>
          <span>Vu = {design.vuKn} kN</span>
        </div>
      </div>
    </div>
  );
};

export const RebarDetailingView: React.FC<RebarDetailingViewProps> = ({
  model,
  selectedFrameId,
  onSelectFrame,
  onLocateIn3D,
  concreteParams: params,
  onChangeConcreteParams: setParams,
  rebarSourceMode,
  onChangeRebarSourceMode: setRebarSourceMode,
  midasRebarSortMode = 'property',
  onChangeMidasRebarSortMode,
  drawingCatalog: externalDrawingCatalog,
  jumpRequestCounter = 0,
}) => {
  const treeContainerRef = useRef<HTMLDivElement | null>(null);
  const lastHandledJumpRef = useRef<number>(-1);

  const activeResults = useMemo(() => getGoverningEnvelopeResults(model), [model]);

  const hasMidasRebar = useMemo(() => hasMidasRebarData(model), [model]);
  const hasMidasPropertyRebar = Boolean(
    model.midasRebarByProperty && Object.keys(model.midasRebarByProperty).length > 0
  );
  const hasMidasMemberRebar = Boolean(
    model.midasRebarByMember && Object.keys(model.midasRebarByMember).length > 0
  );
  const hasSeparatedMidasModes = hasMidasPropertyRebar && hasMidasMemberRebar;

  // Complete Taiwan CAD Drawing Tree Catalog (一般事項 / 平面圖 / 立面圖 / 構件列表)
  const drawingCatalog = useMemo(
    () =>
      externalDrawingCatalog ??
      buildDrawingCatalog(model, activeResults, rebarSourceMode, params, midasRebarSortMode),
    [externalDrawingCatalog, model, activeResults, rebarSourceMode, params, midasRebarSortMode]
  );

  // Resolve initial sheet synchronously if arriving with a pre-selected 3D member (zero flicker)
  const initialFrameMatch = useMemo(() => {
    if (!selectedFrameId) return null;
    const frame = model.frames.find((f) => f.id === selectedFrameId) || null;
    return findDrawingSheetForFrame(drawingCatalog, frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [sidebarMode, setSidebarMode] = useState<'tree' | 'member'>(() => {
    if (selectedFrameId && !initialFrameMatch) {
      const frame = model.frames.find((f) => f.id === selectedFrameId);
      if (frame && (frame.type === 'beam' || frame.type === 'column')) return 'member';
    }
    return 'tree';
  });
  const [selectedDrawingId, setSelectedDrawingId] = useState<string>(
    () => initialFrameMatch?.drawingId || ''
  );
  const [expandedFolders, setExpandedFolders] = useState<{
    plans: boolean;
    elevations: boolean;
    members: boolean;
  }>({
    plans: true,
    elevations: true,
    members: true,
  });

  const [memberFilter, setMemberFilter] = useState<'beam' | 'column'>(() => {
    const initial = selectedFrameId ? model.frames.find((f) => f.id === selectedFrameId) : null;
    return initial?.type === 'column' ? 'column' : 'beam';
  });

  useEffect(() => {
    if (!selectedFrameId) return;
    const match = model.frames.find((f) => f.id === selectedFrameId);
    if (match && (match.type === 'beam' || match.type === 'column')) {
      setMemberFilter(match.type);
    }
  }, [selectedFrameId, model.frames]);
  const [storyFilter, setStoryFilter] = useState<string>('ALL');
  const [inlineDrawingMode, setInlineDrawingMode] = useState<'rc05' | 'classic'>('rc05');
  const [inlineBeamStyle, setInlineBeamStyle] = useState<Rc05BeamStyle>(() =>
    initialFrameMatch?.sheetKind === 'secondary' ? 'secondary' : 'girder'
  );
  const [isRebarSettingsOpen, setIsRebarSettingsOpen] = useState<boolean>(false);
  const [isDetailingSettingsOpen, setIsDetailingSettingsOpen] = useState<boolean>(false);
  const [detailingSettingsTab, setDetailingSettingsTab] = useState<Rc05BeamStyle>('girder');
  const [beamViewMode, setBeamViewMode] = useState<Rc05BeamViewMode>('elevation');
  const [sectionSheetIndex, setSectionSheetIndex] = useState<number>(0);
  const [sheetSize, setSheetSize] = useState<Rc05SheetSize>('A1');
  const [drawingScale, setDrawingScale] = useState<Rc05DrawingScale>(20);
  const [cadEditsByFrame, setCadEditsByFrame] = useState<Record<string, CadSheetEdits>>({});
  const [layers, setLayers] = useState<CadLayerVisibility>({
    conc: true,
    main: true,
    stirrup: true,
    dim: true,
    text: true,
  });

  // Ensure selectedDrawingId always points to a valid node in the current model's catalog
  const validDrawingIds = useMemo(() => {
    const ids = new Set<string>(['general', 'mgn-compare']);
    drawingCatalog.plans.forEach((p) => ids.add(p.id));
    drawingCatalog.elevations.forEach((e) => ids.add(e.id));
    drawingCatalog.girderSheets.forEach((g) => ids.add(g.id));
    drawingCatalog.secondaryBeamSheets.forEach((s) => ids.add(s.id));
    drawingCatalog.columnSheets.forEach((c) => ids.add(c.id));
    return ids;
  }, [drawingCatalog]);

  const effectiveDrawingId = useMemo(() => {
    if (selectedDrawingId && validDrawingIds.has(selectedDrawingId)) {
      return selectedDrawingId;
    }
    return (
      drawingCatalog.girderSheets[0]?.id ||
      drawingCatalog.columnSheets[0]?.id ||
      drawingCatalog.plans[0]?.id ||
      'general'
    );
  }, [selectedDrawingId, validDrawingIds, drawingCatalog]);

  const navigateToFrameSheet = useCallback(
    (frame: FrameDef) => {
      const match = findDrawingSheetForFrame(drawingCatalog, frame);
      if (match) {
        setSidebarMode('tree');
        setSelectedDrawingId(match.drawingId);
        if (match.sheetKind === 'girder' || match.sheetKind === 'secondary') {
          setMemberFilter('beam');
          setInlineBeamStyle(match.sheetKind);
          setBeamViewMode('elevation');
          setStoryFilter('ALL');
          setExpandedFolders((prev) => ({ ...prev, members: true }));
        } else if (match.sheetKind === 'column') {
          setMemberFilter('column');
          setStoryFilter('ALL');
          setExpandedFolders((prev) => ({ ...prev, members: true }));
        } else if (match.sheetKind === 'elevation') {
          setExpandedFolders((prev) => ({ ...prev, elevations: true }));
        } else if (match.sheetKind === 'plan') {
          setExpandedFolders((prev) => ({ ...prev, plans: true }));
        }
        return;
      }

      // Fallback when a member is not present on any tree sheet
      setSidebarMode('member');
      if (frame.type === 'beam' || frame.type === 'column') {
        setMemberFilter(frame.type);
      }
      setStoryFilter(frame.story);
    },
    [drawingCatalog]
  );

  // Auto-jump to the exact rebar sheet whenever triggered from 3D Viewport (or mounted after 3D jump)
  useEffect(() => {
    if (jumpRequestCounter <= 0 || jumpRequestCounter === lastHandledJumpRef.current) return;
    if (!selectedFrameId) return;
    const targetFrame = model.frames.find((f) => f.id === selectedFrameId);
    if (!targetFrame) return;
    lastHandledJumpRef.current = jumpRequestCounter;
    navigateToFrameSheet(targetFrame);
  }, [jumpRequestCounter, selectedFrameId, model.frames, navigateToFrameSheet]);

  // Smoothly scroll the active sheet into view inside the left drawing tree
  useEffect(() => {
    if (sidebarMode !== 'tree' || !effectiveDrawingId) return;
    const container = treeContainerRef.current;
    if (!container) return;
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(effectiveDrawingId)
        : effectiveDrawingId.replace(/"/g, '\\"');
    const el = container.querySelector<HTMLElement>(`[data-drawing-id="${escaped}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [sidebarMode, effectiveDrawingId, jumpRequestCounter]);

  const activePlanSheet = useMemo(
    () =>
      sidebarMode === 'tree'
        ? drawingCatalog.plans.find((p) => p.id === effectiveDrawingId) || null
        : null,
    [sidebarMode, drawingCatalog.plans, effectiveDrawingId]
  );

  const activeElevationSheet = useMemo(
    () =>
      sidebarMode === 'tree'
        ? drawingCatalog.elevations.find((e) => e.id === effectiveDrawingId) || null
        : null,
    [sidebarMode, drawingCatalog.elevations, effectiveDrawingId]
  );

  const activeBeamScheduleSheet = useMemo(() => {
    if (sidebarMode !== 'tree') return null;
    return (
      drawingCatalog.girderSheets.find((g) => g.id === effectiveDrawingId) ||
      drawingCatalog.secondaryBeamSheets.find((s) => s.id === effectiveDrawingId) ||
      null
    );
  }, [sidebarMode, drawingCatalog.girderSheets, drawingCatalog.secondaryBeamSheets, effectiveDrawingId]);

  const activeColumnScheduleSheet = useMemo(
    () =>
      sidebarMode === 'tree'
        ? drawingCatalog.columnSheets.find((c) => c.id === effectiveDrawingId) || null
        : null,
    [sidebarMode, drawingCatalog.columnSheets, effectiveDrawingId]
  );

  const isGeneralNotesView = sidebarMode === 'tree' && effectiveDrawingId === 'general';
  const isMgnCompareView = sidebarMode === 'tree' && effectiveDrawingId === 'mgn-compare';

  const eligibleFrames: FrameDef[] = useMemo(() => {
    return model.frames.filter((f) => {
      if (f.type !== memberFilter) return false;
      if (storyFilter !== 'ALL' && f.story !== storyFilter) return false;
      return true;
    });
  }, [model.frames, memberFilter, storyFilter]);

  const activeFrame = useMemo(() => {
    // In tree mode, keep activeFrame strictly synchronized with the selected girder/secondary/column sheet
    if (sidebarMode === 'tree' && activeBeamScheduleSheet) {
      const sheetFrameIds = new Set<string>();
      for (const row of activeBeamScheduleSheet.rows) {
        for (const sp of row.spans) {
          sheetFrameIds.add(sp.frameId);
          sp.mergedFrameIds?.forEach((id) => sheetFrameIds.add(id));
        }
      }
      if (selectedFrameId && sheetFrameIds.has(selectedFrameId)) {
        const match = model.frames.find((f) => f.id === selectedFrameId && f.type === 'beam');
        if (match) return match;
      }
      if (activeBeamScheduleSheet.primaryFrameId) {
        const primary = model.frames.find((f) => f.id === activeBeamScheduleSheet.primaryFrameId);
        if (primary) return primary;
      }
    }
    if (sidebarMode === 'tree' && activeColumnScheduleSheet) {
      const colFrameIds = new Set<string>();
      for (const st of activeColumnScheduleSheet.stacks) {
        Object.values(st.byStory).forEach((entry) => colFrameIds.add(entry.frame.id));
      }
      if (selectedFrameId && colFrameIds.has(selectedFrameId)) {
        const match = model.frames.find((f) => f.id === selectedFrameId && f.type === 'column');
        if (match) return match;
      }
      if (activeColumnScheduleSheet.primaryFrameId) {
        const primary = model.frames.find((f) => f.id === activeColumnScheduleSheet.primaryFrameId);
        if (primary) return primary;
      }
    }

    if (selectedFrameId) {
      const exact = model.frames.find((f) => f.id === selectedFrameId && f.type !== 'brace');
      if (
        exact &&
        exact.type === memberFilter &&
        (storyFilter === 'ALL' || exact.story === storyFilter)
      ) {
        return exact;
      }
    }
    return eligibleFrames[0] || model.frames.find((f) => f.type !== 'brace') || null;
  }, [
    sidebarMode,
    activeBeamScheduleSheet,
    activeColumnScheduleSheet,
    selectedFrameId,
    model.frames,
    memberFilter,
    storyFilter,
    eligibleFrames,
  ]);

  const activeForce = activeFrame && activeResults ? activeResults.frameForces[activeFrame.id] : null;
  const activeMidasRebar = activeFrame
    ? getMidasRebarForFrame(model, activeFrame.id, midasRebarSortMode) || null
    : null;

  // Automatically detect adjacent collinear beams, merge across interior secondary beams into true
  // column-to-column bays (Ln = clear span between columns), and resolve actual column widths, IDs & grid axes
  const continuousBeamData = useMemo<{
    activeBay: BeamRebarDesignResult | null;
    spans?: BeamRebarDesignResult[];
    jointSupports: boolean[];
    jointLabels: Array<string | null>;
    jointAxisLabels: Array<string | null>;
    jointWidthsCm: number[];
  } | null>(() => {
    if (!activeFrame || activeFrame.type !== 'beam') return null;
    const chain = findContinuousBeamChain(model, activeFrame);
    const merged = buildColumnToColumnBeamChain(
      model,
      chain,
      activeFrame.id,
      activeResults,
      rebarSourceMode,
      params,
      midasRebarSortMode
    );
    if (merged.bays.length === 0) return null;
    return {
      activeBay: merged.activeBay,
      spans: merged.bays.length >= 2 ? merged.bays : undefined,
      jointSupports: merged.jointSupports,
      jointLabels: merged.jointLabels,
      jointAxisLabels: merged.jointAxisLabels,
      jointWidthsCm: merged.jointWidthsCm,
    };
  }, [activeFrame, model, activeResults, rebarSourceMode, params, midasRebarSortMode]);

  const activeDesign = useMemo(() => {
    if (!activeFrame) return null;
    if (activeFrame.type === 'beam' && continuousBeamData?.activeBay) {
      return continuousBeamData.activeBay;
    }
    if (rebarSourceMode === 'midas' && activeMidasRebar) {
      return buildRebarDesignFromMidas(activeFrame, activeMidasRebar, activeForce, params);
    }
    if (!activeForce) return null;
    return designMemberRebar(activeFrame, activeForce, params);
  }, [activeFrame, activeMidasRebar, activeForce, rebarSourceMode, params, continuousBeamData]);

  const continuousBeamSpans = continuousBeamData?.spans;
  const continuousJointSupports = continuousBeamData?.jointSupports;
  const continuousJointLabels = continuousBeamData?.jointLabels;
  const continuousJointAxisLabels = continuousBeamData?.jointAxisLabels;
  const continuousJointWidthsCm = continuousBeamData?.jointWidthsCm;

  const storyOrder = useMemo(() => model.stories.map((s) => s.name), [model.stories]);

  // Multi-story stacked continuous beam elevation rows:
  // - In tree mode on a girder/secondary schedule sheet, strictly use that sheet's exact rows.
  // - In member search mode, when a specific story is selected, strictly display THAT exact story (no +1 offset).
  const stackedElevationRows = useMemo<BeamElevationRowData[] | undefined>(() => {
    if (sidebarMode === 'tree' && activeBeamScheduleSheet) {
      if (activeBeamScheduleSheet.rows.length === 0) return undefined;
      if (activeFrame) {
        const hasMatchRow = activeBeamScheduleSheet.rows.some((r) =>
          r.spans.some(
            (sp) =>
              sp.frameId === activeFrame.id ||
              Boolean(sp.mergedFrameIds?.includes(activeFrame.id))
          )
        );
        if (hasMatchRow) {
          return activeBeamScheduleSheet.rows.map((r) => ({
            ...r,
            isActiveStory: r.spans.some(
              (sp) =>
                sp.frameId === activeFrame.id ||
                Boolean(sp.mergedFrameIds?.includes(activeFrame.id))
            ),
          }));
        }
      }
      return activeBeamScheduleSheet.rows;
    }
    if (!activeFrame || activeFrame.type !== 'beam') return undefined;
    if (storyFilter !== 'ALL') {
      const exactRow = buildStackedBeamElevationRows(
        model,
        activeFrame,
        activeResults,
        rebarSourceMode,
        params,
        1,
        midasRebarSortMode
      );
      const onlyFiltered = exactRow.filter((r) => r.story === storyFilter);
      if (onlyFiltered.length > 0) return onlyFiltered;
      return exactRow.length > 0 ? exactRow : undefined;
    }
    const allAxisRows = buildStackedBeamElevationRows(
      model,
      activeFrame,
      activeResults,
      rebarSourceMode,
      params,
      3,
      midasRebarSortMode
    );
    return allAxisRows.length > 0 ? allAxisRows : undefined;
  }, [
    sidebarMode,
    activeBeamScheduleSheet,
    activeFrame,
    model,
    activeResults,
    rebarSourceMode,
    params,
    storyFilter,
    midasRebarSortMode,
  ]);

  // All beam designs in the active story scope, merged per column-to-column bay & consolidated onto section sheets
  const allBeamDesigns = useMemo<BeamRebarDesignResult[]>(() => {
    const beamFrames = model.frames.filter(
      (f) => f.type === 'beam' && (storyFilter === 'ALL' || f.story === storyFilter)
    );
    return buildMergedStoryBeamDesigns(
      model,
      beamFrames,
      activeResults,
      rebarSourceMode,
      params,
      midasRebarSortMode
    );
  }, [model, storyFilter, activeResults, rebarSourceMode, params, midasRebarSortMode]);

  const sectionSheets = useMemo(
    () => buildBeamSectionSheets(allBeamDesigns, sheetSize, drawingScale, storyOrder),
    [allBeamDesigns, sheetSize, drawingScale, storyOrder]
  );

  const safeSectionSheetIndex = Math.max(
    0,
    Math.min(sectionSheetIndex, Math.max(0, sectionSheets.length - 1))
  );
  const sectionScopeLabel = storyFilter === 'ALL' ? '全部樓層' : `${storyFilter} 樓層`;

  // Clamp page index when sheet count changes (e.g. changing scale, paper size, or story filter)
  useEffect(() => {
    if (sectionSheetIndex >= sectionSheets.length) {
      setSectionSheetIndex(Math.max(0, sectionSheets.length - 1));
    }
  }, [sectionSheetIndex, sectionSheets.length]);

  // Auto-jump to the section sheet containing the selected beam when user picks a beam in the sidebar
  useEffect(() => {
    if (!activeFrame || activeFrame.type !== 'beam' || beamViewMode !== 'sections') return;
    const foundIdx = sectionSheets.findIndex((pg) =>
      pg.rows.some(
        (r) =>
          r.beam.frameId === activeFrame.id ||
          Boolean(r.beam.mergedFrameIds?.includes(activeFrame.id))
      )
    );
    if (foundIdx >= 0) {
      setSectionSheetIndex(foundIdx);
    }
  }, [activeFrame?.id, beamViewMode, sectionSheets]);

  const activeSheetCadKey = activeDesign
    ? activeDesign.kind === 'beam' && beamViewMode === 'sections'
      ? `beam-sections:${sectionScopeLabel}:${sheetSize}:${drawingScale}:p${safeSectionSheetIndex}`
      : `${activeDesign.frameId}:${activeDesign.kind === 'beam' ? beamViewMode : 'col'}`
    : '';

  const allColumnStacks = useMemo(
    () => drawingCatalog.columnSheets.flatMap((s) => s.stacks),
    [drawingCatalog.columnSheets]
  );
  const allColumnStories = useMemo(
    () => drawingCatalog.columnSheets[0]?.stories ?? [],
    [drawingCatalog.columnSheets]
  );

  const handleExportColumnScheduleDxf = () => {
    if (allColumnStacks.length === 0 || allColumnStories.length === 0) return;
    const dxfContent = generateAllColumnsA1Dxf(
      allColumnStacks,
      allColumnStories,
      params,
      drawingScale
    );
    downloadTextFile(
      `${model.metadata.id}_Column_Sections_A1_1-${drawingScale}.dxf`,
      dxfContent,
      'application/dxf;charset=utf-8'
    );
  };

  const handleExportSingleDxf = () => {
    if (!activeDesign) return;
    if (activeDesign.kind === 'column' && allColumnStacks.length > 0 && allColumnStories.length > 0) {
      handleExportColumnScheduleDxf();
      return;
    }
    const dxfContent = generateSingleMemberDxf(
      activeDesign,
      params,
      continuousBeamSpans,
      activeDesign.kind === 'beam' && beamViewMode === 'sections'
        ? { mode: 'sections', allBeamDesigns, storyOrder, drawingScale, sheetSize }
        : {
            mode: 'elevation',
            beamStyle: inlineBeamStyle,
            storyOrder,
            continuousJointSupports,
            continuousJointLabels,
            continuousJointAxisLabels,
            continuousJointWidthsCm,
            stackedElevationRows,
          }
    );
    const filename =
      activeDesign.kind === 'beam' && beamViewMode === 'sections'
        ? `${model.metadata.id}_${storyFilter === 'ALL' ? 'ALL' : storyFilter}_Beam_Sections_1-${drawingScale}.dxf`
        : activeDesign.kind === 'column'
          ? `${activeDesign.label}_column_section.dxf`
          : `${activeDesign.label}_rebar.dxf`;
    downloadTextFile(filename, dxfContent, 'application/dxf;charset=utf-8');
  };

  const handleExportStoryBatchDxf = () => {
    if (!activeResults) return;
    const targetStory = storyFilter === 'ALL' ? activeFrame?.story || model.stories[0]?.name : storyFilter;
    const storyBeamFrames = model.frames.filter(
      (f) => f.story === targetStory && f.type === 'beam'
    );
    const storyColFrames = model.frames.filter(
      (f) => f.story === targetStory && f.type === 'column'
    );
    const beamDesigns = buildMergedStoryBeamDesigns(
      model,
      storyBeamFrames,
      activeResults,
      rebarSourceMode,
      params,
      midasRebarSortMode
    ).slice(0, 10);
    const colDesigns = storyColFrames
      .map((fr) => {
        const force = activeResults.frameForces[fr.id] || null;
        const mRebar = getMidasRebarForFrame(model, fr.id, midasRebarSortMode);
        if (rebarSourceMode === 'midas' && mRebar) {
          return buildRebarDesignFromMidas(fr, mRebar, force, params);
        }
        return force ? designMemberRebar(fr, force, params) : null;
      })
      .filter((d): d is NonNullable<typeof d> => d !== null);
    const designs = [...beamDesigns, ...colDesigns];

    if (designs.length === 0) return;
    const dxfContent = generateBatchRebarDxf(designs, params, drawingScale);
    downloadTextFile(
      `${model.metadata.id}_${targetStory}_RC_Detailing_Sheet.dxf`,
      dxfContent,
      'application/dxf;charset=utf-8'
    );
  };

  const activeFrameIndex = useMemo(() => {
    if (!activeFrame) return -1;
    return eligibleFrames.findIndex((f) => f.id === activeFrame.id);
  }, [activeFrame, eligibleFrames]);

  const handlePrevMember = () => {
    if (activeFrameIndex > 0) {
      onSelectFrame(eligibleFrames[activeFrameIndex - 1].id);
    }
  };

  const handleNextMember = () => {
    if (activeFrameIndex >= 0 && activeFrameIndex < eligibleFrames.length - 1) {
      onSelectFrame(eligibleFrames[activeFrameIndex + 1].id);
    }
  };

  const toggleLayer = (key: keyof CadLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleFolder = (key: 'plans' | 'elevations' | 'members') => {
    setExpandedFolders((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectTreeDrawing = (drawingId: string) => {
    setSidebarMode('tree');
    setSelectedDrawingId(drawingId);
    const girder = drawingCatalog.girderSheets.find((g) => g.id === drawingId);
    if (girder) {
      setMemberFilter('beam');
      setInlineBeamStyle('girder');
      setBeamViewMode('elevation');
      if (girder.primaryFrameId) onSelectFrame(girder.primaryFrameId);
      return;
    }
    const sec = drawingCatalog.secondaryBeamSheets.find((s) => s.id === drawingId);
    if (sec) {
      setMemberFilter('beam');
      setInlineBeamStyle('secondary');
      setBeamViewMode('elevation');
      if (sec.primaryFrameId) onSelectFrame(sec.primaryFrameId);
      return;
    }
    const colSheet = drawingCatalog.columnSheets.find((c) => c.id === drawingId);
    if (colSheet) {
      setMemberFilter('column');
      if (colSheet.primaryFrameId) onSelectFrame(colSheet.primaryFrameId);
    }
  };

  const handleInspectFrameFromPlanOrElev = (frame: FrameDef) => {
    onSelectFrame(frame.id);
    navigateToFrameSheet(frame);
  };

  const handleStoryFilterChange = (nextStory: string) => {
    setStoryFilter(nextStory);
    if (nextStory !== 'ALL') {
      const matching = model.frames.find(
        (f) => f.type === memberFilter && f.story === nextStory
      );
      if (matching) {
        onSelectFrame(matching.id);
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#090d16]">
      <div className="max-w-[1440px] mx-auto px-5 py-4 space-y-3">
        {/* Compact Header & Collapsible Itemized Settings */}
        {(() => {
          const allowed =
            params.allowedStirrupSpacings !== undefined
              ? params.allowedStirrupSpacings
              : rebarSourceMode === 'midas'
                ? []
                : DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM;
          const isRawMode = allowed.length === 0;
          const toggleSpacing = (sp: number) => {
            setParams((p) => {
              const cur =
                p.allowedStirrupSpacings !== undefined
                  ? p.allowedStirrupSpacings
                  : rebarSourceMode === 'midas'
                    ? []
                    : DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM;
              const exists = cur.includes(sp);
              const next = exists
                ? cur.filter((v) => v !== sp)
                : [...cur, sp].sort((a, b) => a - b);
              return { ...p, allowedStirrupSpacings: next };
            });
          };
          const r = getBeamDetailingRatios(params, inlineBeamStyle);
          const sourceSummary = hasMidasRebar
            ? rebarSourceMode === 'midas'
              ? midasRebarSortMode === 'property'
                ? '依斷面 (Property)'
                : '依構件 (Member)'
              : '規範重算'
            : '規範計算';
          const stirrupSummary = isRawMode ? '間距原值' : `間距 @${allowed.join('/')}`;

          return (
            <div className="space-y-2 pb-3 border-b border-slate-800/80">
              {/* Top Single-Row Header */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0 flex items-baseline gap-3 flex-wrap">
                  <h1 className="text-lg font-semibold text-slate-100 tracking-tight whitespace-nowrap">
                    RC 鋼筋配筋設計與 CAD 詳圖
                  </h1>
                  <span className="text-[11px] font-mono text-slate-400 truncate">
                    {hasMidasRebar && rebarSourceMode === 'midas'
                      ? `${model.midasMaterial?.designCode || 'TWN-USD112'} · f'c=${activeDesign?.fc ?? params.fc} · fy=${activeDesign?.fy ?? params.fy} · fys=${activeDesign?.fyt ?? params.fyt}`
                      : `台灣 112 年規範 · f'c=${activeDesign?.fc ?? params.fc} · fy=${activeDesign?.fy ?? params.fy} · fys=${activeDesign?.fyt ?? params.fyt} · ${params.seismicClass}`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasMidasRebar && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isMgnCompareView) {
                          const fallback =
                            drawingCatalog.girderSheets[0]?.id ||
                            drawingCatalog.columnSheets[0]?.id ||
                            'general';
                          handleSelectTreeDrawing(fallback);
                        } else {
                          handleSelectTreeDrawing('mgn-compare');
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                        isMgnCompareView
                          ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-200 font-semibold'
                          : 'bg-[#111827] border-slate-700 text-emerald-300 hover:border-emerald-500/60 hover:text-emerald-200'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                      <span>MGN 配筋比對表</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsRebarSettingsOpen((v) => !v)}
                    aria-expanded={isRebarSettingsOpen}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                      isRebarSettingsOpen
                        ? 'bg-sky-500/15 border-sky-500/60 text-sky-200'
                        : 'bg-[#111827] border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                    <span>配筋設定</span>
                    <span className="hidden md:inline text-[11px] font-mono text-slate-400 border-l border-slate-700 pl-1.5 ml-0.5">
                      {sourceSummary} · {stirrupSummary}
                    </span>
                    {isRebarSettingsOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleExportStoryBatchDxf}
                    disabled={!activeDesign}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#111827] border border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>本層圖集 DXF</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportSingleDxf}
                    disabled={!activeDesign}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{activeDesign?.kind === 'column' ? '下載柱斷面 A1 .DXF' : '下載構件 .DXF'}</span>
                  </button>
                </div>
              </div>

              {/* Collapsible Itemized Settings List (條列整理) */}
              {isRebarSettingsOpen && (
                <div className="rounded-lg bg-[#111827] border border-slate-800 divide-y divide-slate-800/80 text-xs">
                  {/* Item 1: 配筋來源 */}
                  {hasMidasRebar && (
                    <div className="grid grid-cols-1 md:grid-cols-[150px_1fr] items-center gap-2 px-3.5 py-2">
                      <div className="font-semibold text-slate-300">1. 配筋資料來源</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRebarSourceMode('midas');
                            onChangeMidasRebarSortMode?.('property');
                          }}
                          disabled={!hasMidasPropertyRebar && hasMidasMemberRebar}
                          title={
                            !hasMidasPropertyRebar && hasMidasMemberRebar
                              ? '此 .mgn 檔案不含斷面配筋表 (RcDesignBeamSectTable)'
                              : !hasSeparatedMidasModes
                                ? '舊版專案存檔僅含單一配筋表，重新匯入 .mgn 後即可分開切換 Property / Member'
                                : '採用 Midas Gen Sorted by Property（同斷面統一配筋，與 MIDAS DShop 一致）'
                          }
                          className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                            rebarSourceMode === 'midas' && midasRebarSortMode === 'property'
                              ? 'bg-sky-500/20 border-sky-500/60 text-sky-300 font-semibold'
                              : 'bg-[#090d16] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          Sorted by Property (依斷面)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRebarSourceMode('midas');
                            onChangeMidasRebarSortMode?.('member');
                          }}
                          disabled={!hasMidasMemberRebar && hasMidasPropertyRebar}
                          title={
                            !hasMidasMemberRebar && hasMidasPropertyRebar
                              ? '此 .mgn 檔案不含單支構件配筋表 (RcDesignBeamTable)'
                              : !hasSeparatedMidasModes
                                ? '舊版專案存檔僅含單一配筋表，重新匯入 .mgn 後即可分開切換 Property / Member'
                                : '採用 Midas Gen Sorted by Member（保留各構件獨立配筋）'
                          }
                          className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                            rebarSourceMode === 'midas' && midasRebarSortMode === 'member'
                              ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 font-semibold'
                              : 'bg-[#090d16] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          Sorted by Member (依構件)
                        </button>
                        <button
                          type="button"
                          onClick={() => setRebarSourceMode('recalc')}
                          className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                            rebarSourceMode === 'recalc'
                              ? 'bg-amber-500/20 border-amber-500/60 text-amber-300 font-semibold'
                              : 'bg-[#090d16] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          }`}
                        >
                          依內力規範重算
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Item 2: 箍筋施工間距 */}
                  <div className="grid grid-cols-1 md:grid-cols-[150px_1fr] items-center gap-2 px-3.5 py-2">
                    <div>
                      <div className="font-semibold text-slate-300">
                        {hasMidasRebar ? '2.' : '1.'} 箍筋施工間距 (cm)
                      </div>
                      <div className="text-[10px] text-slate-500">向下歸整保守值</div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {STIRRUP_SPACING_CANDIDATES_CM.map((sp) => {
                          const active = allowed.includes(sp);
                          return (
                            <button
                              key={sp}
                              type="button"
                              onClick={() => toggleSpacing(sp)}
                              className={`px-2 py-0.5 rounded font-mono text-[11px] border transition-colors ${
                                active
                                  ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 font-semibold'
                                  : 'bg-[#090d16] border-slate-800 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              @{sp}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            setParams((p) => ({
                              ...p,
                              allowedStirrupSpacings: [...DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM],
                            }))
                          }
                          className="px-2 py-0.5 rounded bg-[#090d16] border border-slate-700 text-slate-300 hover:text-sky-300 hover:border-sky-500/50 transition-colors"
                        >
                          慣用
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setParams((p) => ({
                              ...p,
                              allowedStirrupSpacings: [7.5, 10, 12.5, 15, 17.5, 20, 25],
                            }))
                          }
                          className="px-2 py-0.5 rounded bg-[#090d16] border border-slate-700 text-slate-300 hover:text-sky-300 hover:border-sky-500/50 transition-colors"
                        >
                          2.5cm 級距
                        </button>
                        <button
                          type="button"
                          onClick={() => setParams((p) => ({ ...p, allowedStirrupSpacings: [] }))}
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            isRawMode
                              ? 'bg-amber-500/20 border-amber-500/60 text-amber-300 font-semibold'
                              : 'bg-[#090d16] border-slate-700 text-slate-400 hover:text-amber-300'
                          }`}
                        >
                          不歸整
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Item 3: 梁主筋截斷與箍筋區 */}
                  <div className="grid grid-cols-1 md:grid-cols-[150px_1fr] items-center gap-2 px-3.5 py-2">
                    <div className="font-semibold text-slate-300">
                      {hasMidasRebar ? '3.' : '2.'} 截斷與箍筋區比例
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-300">
                        {inlineBeamStyle === 'girder' ? '大梁' : '小梁'}：a={r.topOuterRatio.toFixed(3)} · b={r.topInnerRatio.toFixed(3)} · c={r.botOuterRatio.toFixed(3)} · d={r.botInnerRatio.toFixed(3)} · e={r.stirrupEndRatio.toFixed(3)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailingSettingsTab(inlineBeamStyle);
                          setIsDetailingSettingsOpen(true);
                        }}
                        title="設定大梁／小梁主筋截斷點 (a, b, c, d) 與梁肋筋配置範圍 (e, f)"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/15 border border-amber-500/50 text-amber-200 hover:bg-amber-500/25 transition-colors text-[11px] font-medium"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        <span>調整截斷/箍筋參數</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Main 2-Column Engineering Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-5 items-start">
          {/* Left Panel: 設計圖列表 (Taiwan RC CAD Drawing Tree) + 構件檢索 */}
          <div className="space-y-4">
            <div className="rounded-lg bg-[#111827] border border-slate-800/90 overflow-hidden">
              {/* Top Panel Title & Mode Toggle */}
              <div className="px-3 py-2.5 border-b border-slate-800 bg-[#0d1422] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <ListTree className="w-3.5 h-3.5 text-sky-400" />
                  <span>設計圖列表</span>
                </div>
                <div className="flex items-center gap-0.5 rounded bg-[#090d16] p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSidebarMode('tree')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                      sidebarMode === 'tree'
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ListTree className="w-3 h-3" />
                    <span>圖面分類</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarMode('member')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                      sidebarMode === 'member'
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Search className="w-3 h-3" />
                    <span>構件檢索</span>
                  </button>
                </div>
              </div>

              {sidebarMode === 'tree' ? (
                /* Taiwan RC CAD Classic Hierarchical Tree (設計圖列表) */
                <div
                  ref={treeContainerRef}
                  className="max-h-[680px] overflow-y-auto py-2 px-2 text-xs select-none font-sans"
                >
                  {/* Root Leaf: 一般事項 */}
                  <button
                    type="button"
                    data-drawing-id="general"
                    onClick={() => handleSelectTreeDrawing('general')}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-left transition-colors ${
                      effectiveDrawingId === 'general'
                        ? 'bg-[#0078d7] text-white font-medium'
                        : 'text-slate-200 hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 inline-flex items-center justify-center shrink-0" />
                    <BookOpen
                      className={`w-3.5 h-3.5 shrink-0 ${
                        effectiveDrawingId === 'general' ? 'text-white' : 'text-fuchsia-400'
                      }`}
                    />
                    <span className="truncate">一般事項</span>
                  </button>

                  {/* Root Leaf: MGN 配筋比對表 */}
                  {hasMidasRebar && (
                    <button
                      type="button"
                      data-drawing-id="mgn-compare"
                      onClick={() => handleSelectTreeDrawing('mgn-compare')}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 mt-0.5 rounded text-left transition-colors ${
                        effectiveDrawingId === 'mgn-compare'
                          ? 'bg-[#0078d7] text-white font-medium'
                          : 'text-slate-200 hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 inline-flex items-center justify-center shrink-0" />
                      <Table2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          effectiveDrawingId === 'mgn-compare' ? 'text-white' : 'text-emerald-400'
                        }`}
                      />
                      <span className="truncate">MGN 配筋比對表</span>
                    </button>
                  )}

                  {/* Folder 1: 平面圖 */}
                  <div className="mt-0.5">
                    <button
                      type="button"
                      onClick={() => toggleFolder('plans')}
                      className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-slate-200 hover:bg-slate-800/60 transition-colors"
                    >
                      <span className="w-3.5 h-3.5 inline-flex items-center justify-center border border-slate-600 rounded-[2px] text-slate-400 bg-[#090d16] shrink-0">
                        {expandedFolders.plans ? (
                          <Minus className="w-2.5 h-2.5" />
                        ) : (
                          <Plus className="w-2.5 h-2.5" />
                        )}
                      </span>
                      {expandedFolders.plans ? (
                        <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      <span className="font-medium truncate">平面圖</span>
                      <span className="ml-auto text-[10px] font-mono text-slate-500">
                        {drawingCatalog.plans.length}
                      </span>
                    </button>

                    {expandedFolders.plans && (
                      <div className="ml-3.5 pl-3 border-l border-dotted border-slate-700/90 space-y-0.5 mt-0.5">
                        {drawingCatalog.plans.map((pl) => {
                          const isSel = effectiveDrawingId === pl.id;
                          return (
                            <button
                              key={pl.id}
                              type="button"
                              data-drawing-id={pl.id}
                              onClick={() => handleSelectTreeDrawing(pl.id)}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left transition-colors ${
                                isSel
                                  ? 'bg-[#0078d7] text-white font-medium'
                                  : 'text-slate-300 hover:bg-slate-800/60'
                              }`}
                            >
                              <LayoutGrid
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isSel ? 'text-white' : 'text-sky-400'
                                }`}
                              />
                              <span className="truncate">{pl.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Folder 2: 立面圖 */}
                  <div className="mt-1">
                    <button
                      type="button"
                      onClick={() => toggleFolder('elevations')}
                      className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-slate-200 hover:bg-slate-800/60 transition-colors"
                    >
                      <span className="w-3.5 h-3.5 inline-flex items-center justify-center border border-slate-600 rounded-[2px] text-slate-400 bg-[#090d16] shrink-0">
                        {expandedFolders.elevations ? (
                          <Minus className="w-2.5 h-2.5" />
                        ) : (
                          <Plus className="w-2.5 h-2.5" />
                        )}
                      </span>
                      {expandedFolders.elevations ? (
                        <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      <span className="font-medium truncate">立面圖</span>
                      <span className="ml-auto text-[10px] font-mono text-slate-500">
                        {drawingCatalog.elevations.length}
                      </span>
                    </button>

                    {expandedFolders.elevations && (
                      <div className="ml-3.5 pl-3 border-l border-dotted border-slate-700/90 space-y-0.5 mt-0.5">
                        {drawingCatalog.elevations.map((el) => {
                          const isSel = effectiveDrawingId === el.id;
                          return (
                            <button
                              key={el.id}
                              type="button"
                              data-drawing-id={el.id}
                              onClick={() => handleSelectTreeDrawing(el.id)}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left transition-colors ${
                                isSel
                                  ? 'bg-[#0078d7] text-white font-medium'
                                  : 'text-slate-300 hover:bg-slate-800/60'
                              }`}
                            >
                              <Rows3
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isSel ? 'text-white' : 'text-pink-400'
                                }`}
                              />
                              <span className="truncate">{el.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Folder 3: 構件列表 */}
                  <div className="mt-1">
                    <button
                      type="button"
                      onClick={() => toggleFolder('members')}
                      className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-slate-200 hover:bg-slate-800/60 transition-colors"
                    >
                      <span className="w-3.5 h-3.5 inline-flex items-center justify-center border border-slate-600 rounded-[2px] text-slate-400 bg-[#090d16] shrink-0">
                        {expandedFolders.members ? (
                          <Minus className="w-2.5 h-2.5" />
                        ) : (
                          <Plus className="w-2.5 h-2.5" />
                        )}
                      </span>
                      {expandedFolders.members ? (
                        <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      <span className="font-medium truncate">構件列表</span>
                      <span className="ml-auto text-[10px] font-mono text-slate-500">
                        {drawingCatalog.girderSheets.length +
                          drawingCatalog.secondaryBeamSheets.length +
                          drawingCatalog.columnSheets.length}
                      </span>
                    </button>

                    {expandedFolders.members && (
                      <div className="ml-3.5 pl-3 border-l border-dotted border-slate-700/90 space-y-0.5 mt-0.5">
                        {/* 大梁縱向配筋表 (g-p) */}
                        {drawingCatalog.girderSheets.map((gs) => {
                          const isSel = effectiveDrawingId === gs.id;
                          return (
                            <button
                              key={gs.id}
                              type="button"
                              data-drawing-id={gs.id}
                              title={`${gs.label} (${gs.axisSummary})`}
                              onClick={() => handleSelectTreeDrawing(gs.id)}
                              className={`w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded text-left transition-colors ${
                                isSel
                                  ? 'bg-[#0078d7] text-white font-medium'
                                  : 'text-slate-300 hover:bg-slate-800/60'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Table2
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isSel ? 'text-white' : 'text-cyan-400'
                                  }`}
                                />
                                <span className="truncate">{gs.label}</span>
                              </span>
                              <span
                                className={`text-[10px] font-mono shrink-0 ${
                                  isSel ? 'text-sky-100' : 'text-slate-500'
                                }`}
                              >
                                {gs.axisSummary.split(' · ')[0]}
                              </span>
                            </button>
                          );
                        })}

                        {/* 小梁縱向配筋表 (g-p) */}
                        {drawingCatalog.secondaryBeamSheets.map((ss) => {
                          const isSel = effectiveDrawingId === ss.id;
                          return (
                            <button
                              key={ss.id}
                              type="button"
                              data-drawing-id={ss.id}
                              title={`${ss.label} (${ss.axisSummary})`}
                              onClick={() => handleSelectTreeDrawing(ss.id)}
                              className={`w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded text-left transition-colors ${
                                isSel
                                  ? 'bg-[#0078d7] text-white font-medium'
                                  : 'text-slate-300 hover:bg-slate-800/60'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Table2
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isSel ? 'text-white' : 'text-emerald-400'
                                  }`}
                                />
                                <span className="truncate">{ss.label}</span>
                              </span>
                              {ss.rows.length === 0 && (
                                <span
                                  className={`text-[10px] font-mono shrink-0 ${
                                    isSel ? 'text-sky-100' : 'text-slate-500'
                                  }`}
                                >
                                  0
                                </span>
                              )}
                            </button>
                          );
                        })}

                        {/* 柱斷面表 (1), (2), ... */}
                        {drawingCatalog.columnSheets.map((cs) => {
                          const isSel = effectiveDrawingId === cs.id;
                          return (
                            <button
                              key={cs.id}
                              type="button"
                              data-drawing-id={cs.id}
                              title={`${cs.label} (${cs.rangeSummary})`}
                              onClick={() => handleSelectTreeDrawing(cs.id)}
                              className={`w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded text-left transition-colors ${
                                isSel
                                  ? 'bg-[#0078d7] text-white font-medium'
                                  : 'text-slate-300 hover:bg-slate-800/60'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Table2
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isSel ? 'text-white' : 'text-amber-300'
                                  }`}
                                />
                                <span className="truncate">{cs.label}</span>
                              </span>
                              <span
                                className={`text-[10px] font-mono shrink-0 ${
                                  isSel ? 'text-sky-100' : 'text-slate-500'
                                }`}
                              >
                                {cs.rangeSummary}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Individual Member Search Panel (with fixed story synchronization) */
                <>
                  <div className="p-3 border-b border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 rounded bg-[#090d16] p-0.5 border border-slate-800">
                        <button
                          type="button"
                          onClick={() => {
                            setMemberFilter('beam');
                            setParams((p) => ({ ...p, overrideB: undefined, overrideH: undefined }));
                          }}
                          className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                            memberFilter === 'beam'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          梁配筋
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMemberFilter('column');
                            setParams((p) => ({ ...p, overrideB: undefined, overrideH: undefined }));
                          }}
                          className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                            memberFilter === 'column'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          柱配筋
                        </button>
                      </div>

                      <select
                        aria-label="選擇樓層"
                        value={storyFilter}
                        onChange={(e) => handleStoryFilterChange(e.target.value)}
                        className="bg-[#090d16] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200"
                      >
                        <option value="ALL">全部樓層</option>
                        {drawingCatalog.storiesTopDown.map((st) => (
                          <option key={st.name} value={st.name}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="max-h-[560px] overflow-y-auto divide-y divide-slate-800/60">
                    {eligibleFrames.slice(0, 120).map((fr) => {
                      const force = activeResults?.frameForces[fr.id];
                      const mRebar = getMidasRebarForFrame(model, fr.id, midasRebarSortMode);
                      const isSel = activeFrame?.id === fr.id;
                      return (
                        <button
                          key={fr.id}
                          type="button"
                          onClick={() => onSelectFrame(fr.id)}
                          className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                            isSel ? 'bg-sky-500/15' : 'hover:bg-slate-800/45'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-mono font-semibold text-slate-100 truncate">
                              {fr.label}{' '}
                              <span className="font-normal text-slate-400">· {fr.section}</span>
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5 truncate">
                              {mRebar && Math.abs(force?.maxM3 ?? 0) < 0.1
                                ? mRebar.summaryText
                                : `M3=${Math.abs(force?.maxM3 ?? 0).toFixed(0)} kN·m · V2=${Math.abs(force?.maxV2 ?? 0).toFixed(0)} kN`}
                            </div>
                          </div>
                          <span className="text-[11px] font-mono text-sky-300 shrink-0">
                            {fr.story}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Panel: Selected Drawing View / CAD Rebar Sheet & Code Verification Table */}
          <div className="space-y-5 min-w-0">
            {isGeneralNotesView ? (
              <GeneralNotesCadView
                model={model}
                catalog={drawingCatalog}
                params={params}
                onChangeParams={setParams}
              />
            ) : isMgnCompareView ? (
              <MgnRebarCompareView
                model={model}
                activeResults={activeResults}
                params={params}
                midasRebarSortMode={midasRebarSortMode}
                hasMidasPropertyRebar={hasMidasPropertyRebar}
                hasMidasMemberRebar={hasMidasMemberRebar}
                onChangeMidasRebarSortMode={onChangeMidasRebarSortMode}
                onInspectFrame={handleInspectFrameFromPlanOrElev}
              />
            ) : activePlanSheet ? (
              <StructuralPlanCadView
                model={model}
                catalog={drawingCatalog}
                plan={activePlanSheet}
                onInspectFrame={handleInspectFrameFromPlanOrElev}
                onLocateIn3D={onLocateIn3D}
              />
            ) : activeElevationSheet ? (
              <FrameElevationCadView
                model={model}
                catalog={drawingCatalog}
                elevation={activeElevationSheet}
                onInspectFrame={handleInspectFrameFromPlanOrElev}
                onLocateIn3D={onLocateIn3D}
              />
            ) : activeBeamScheduleSheet && activeBeamScheduleSheet.rows.length === 0 ? (
              <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-10 text-center space-y-3">
                <div className="text-sm font-semibold text-slate-200">
                  {activeBeamScheduleSheet.label} — 目前模型無獨立小梁構件
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  本結構模型所有梁構件均直接支承於柱位，已完整歸類於「大梁縱向配筋表」。當匯入含有柱間次梁（小梁）之 ETABS / Midas 模型時，系統將自動分類顯示於此。
                </p>
                {drawingCatalog.girderSheets[0] && (
                  <button
                    type="button"
                    onClick={() => handleSelectTreeDrawing(drawingCatalog.girderSheets[0].id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
                  >
                    <span>切換至 {drawingCatalog.girderSheets[0].label}</span>
                  </button>
                )}
              </div>
            ) : activeDesign && activeFrame ? (
              <>
                {/* Column Cross-Section Schedule Matrix when 柱斷面表 is active */}
                {activeColumnScheduleSheet && (
                  <ColumnScheduleCadView
                    sheet={activeColumnScheduleSheet}
                    selectedFrameId={activeFrame.id}
                    params={params}
                    onSelectColumnFrame={(fid) => onSelectFrame(fid)}
                    onExportScheduleDxf={handleExportColumnScheduleDxf}
                  />
                )}

                {/* CAD Layer Bar & Member Actions */}
                <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {activeBeamScheduleSheet && (
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-xs font-semibold text-sky-300">
                          {activeBeamScheduleSheet.label} · {activeBeamScheduleSheet.axisSummary}
                        </span>
                      )}
                      <span className="text-sm font-semibold font-mono text-slate-100">
                        {activeDesign.label}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        {activeDesign.sectionLabel} · {activeDesign.rebarSummaryText}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          activeDesign.allPassed ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        · {activeDesign.allPassed ? '規範全項合格' : '部分項目須調整斷面'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeDesign.kind === 'beam' && (
                        <div className="flex items-center rounded bg-[#090d16] p-0.5 border border-slate-800 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setInlineDrawingMode('rc05')}
                            className={`px-2.5 py-0.5 rounded transition-colors ${
                              inlineDrawingMode === 'rc05'
                                ? 'bg-sky-500/20 text-sky-300 font-medium'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            CAD 視窗 (真實比例)
                          </button>
                          <button
                            type="button"
                            onClick={() => setInlineDrawingMode('classic')}
                            className={`px-2.5 py-0.5 rounded transition-colors ${
                              inlineDrawingMode === 'classic'
                                ? 'bg-sky-500/20 text-sky-300 font-medium'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            簡化斷面檢視
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => onLocateIn3D(activeFrame.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>於 3D 檢視構件</span>
                      </button>
                    </div>
                  </div>

                  {/* Midas .mgn DesignDB Raw Rebar Breakdown */}
                  {rebarSourceMode === 'midas' && activeMidasRebar && (
                    <div className="rounded-md bg-[#090d16] border border-sky-500/30 px-3.5 py-2.5 text-[11px] font-mono text-slate-300 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sky-300 font-semibold">
                          Midas .mgn DesignDB 原始配筋明細 (Member #{activeMidasRebar.memberId} ·{' '}
                          {midasRebarSortMode === 'property'
                            ? 'Sorted by Property / 依斷面'
                            : 'Sorted by Member / 依構件'}
                          )
                        </span>
                        <span className="text-slate-400">
                          保護層：
                          {activeMidasRebar.kind === 'beam'
                            ? `上 ${activeMidasRebar.coverTopCm} / 下 ${activeMidasRebar.coverBottomCm} / 側 ${activeMidasRebar.coverSideCm} cm`
                            : `${activeMidasRebar.coverCm} cm`}
                        </span>
                      </div>
                      {activeMidasRebar.kind === 'beam' ? (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-[10.5px] text-slate-400">
                          {(
                            [
                              ['I 端', activeMidasRebar.iSection],
                              ['跨中 M', activeMidasRebar.mSection],
                              ['J 端', activeMidasRebar.jSection],
                            ] as const
                          ).map(([label, sec]) => (
                            <div key={label} className="rounded bg-[#111827] px-2.5 py-1.5 border border-slate-800/80">
                              <span className="text-slate-200 font-semibold">{label}：</span>
                              角筋 {sec.topCornerBars.map((b) => `${b.number}-${b.rebarName}(L${b.layer})`).join('+') || '0'}
                              {' · '}中筋 {sec.topMiddleBars.map((b) => `${b.number}-${b.rebarName}`).join('+') || '0'}
                              {' · '}下筋 {sec.bottomBars.map((b) => `${b.number}-${b.rebarName}(L${b.layer})`).join('+') || '0'}
                              {sec.sideBar ? ` · 腰筋 ${sec.sideBar.number}-${sec.sideBar.rebarName}` : ''}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-slate-400 pt-0.5 space-y-0.5">
                          <div>
                            局部軸對齊：
                            <span className="text-cyan-300">
                              X({activeDesign.kind === 'column' ? (activeDesign.localAxisX ?? 'z') : 'z'}) / Y({activeDesign.kind === 'column' ? (activeDesign.localAxisY ?? 'y') : 'y'}) · β={Number((activeFrame.betaAngleDeg ?? 0).toFixed(1))}°
                            </span>
                            {' · '}角筋 {activeMidasRebar.cornerBar.number}-{activeMidasRebar.cornerBar.rebarName}
                            {' · '}主軸(y面)中筋 {activeMidasRebar.midMajorAxisBar.number}-{activeMidasRebar.midMajorAxisBar.rebarName}
                            {' · '}次軸(z面)中筋 {activeMidasRebar.midMinorAxisBar.number}-{activeMidasRebar.midMinorAxisBar.rebarName}
                          </div>
                          <div>
                            端箍筋：
                            {activeMidasRebar.majorStirrup
                              ? `主向(z) ${activeMidasRebar.majorStirrup.number}-${activeMidasRebar.majorStirrup.rebarName}@${activeMidasRebar.majorStirrup.spacingCm}cm`
                              : '—'}
                            {activeMidasRebar.minorStirrup
                              ? ` / 次向(y) ${activeMidasRebar.minorStirrup.number}-${activeMidasRebar.minorStirrup.rebarName}@${activeMidasRebar.minorStirrup.spacingCm}cm`
                              : ''}
                            {(activeMidasRebar.majorStirrupMid || activeMidasRebar.minorStirrupMid) && (
                              <>
                                {' · '}中央箍筋：
                                {activeMidasRebar.majorStirrupMid
                                  ? `主向(z) ${activeMidasRebar.majorStirrupMid.number}-${activeMidasRebar.majorStirrupMid.rebarName}@${activeMidasRebar.majorStirrupMid.spacingCm}cm`
                                  : '—'}
                                {activeMidasRebar.minorStirrupMid
                                  ? ` / 次向(y) ${activeMidasRebar.minorStirrupMid.number}-${activeMidasRebar.minorStirrupMid.rebarName}@${activeMidasRebar.minorStirrupMid.spacingCm}cm`
                                  : ''}
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Layer Toggles (shown for Columns and Classic Beam mode; Beam CAD viewport has its own layer bar) */}
                  {(activeDesign.kind === 'column' || inlineDrawingMode === 'classic') && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="text-slate-400 mr-1">CAD 圖層顯示：</span>
                      {(
                        [
                          ['conc', 'C-MAIN 混凝土', 'bg-green-500'],
                          ['main', 'C-6 主筋', 'bg-fuchsia-500'],
                          ['stirrup', 'C-6 箍筋', 'bg-purple-400'],
                          ['dim', 'DIM 尺寸線', 'bg-red-500'],
                          ['text', 'TEXT 標註', 'bg-yellow-400'],
                        ] as Array<[keyof CadLayerVisibility, string, string]>
                      ).map(([key, label, dot]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => toggleLayer(key)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono transition-colors ${
                            layers[key]
                              ? 'bg-[#090d16] border-slate-600 text-slate-200'
                              : 'bg-transparent border-slate-800 text-slate-500'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-xs ${dot} ${layers[key] ? 'opacity-100' : 'opacity-25'}`} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Column Cross-Section + P-M Curve (no CAD preview window for columns); Beams keep inline CAD viewport */}
                  {activeDesign.kind === 'column' ? (
                    <ColumnCadSheet design={activeDesign} params={params} layers={layers} />
                  ) : inlineDrawingMode === 'rc05' ? (
                    <div className="space-y-3">
                      <RebarPreviewModal
                        inline={true}
                        isOpen={true}
                        design={activeDesign}
                        continuousSpans={continuousBeamSpans}
                        continuousJointSupports={continuousJointSupports}
                        continuousJointLabels={continuousJointLabels}
                        continuousJointAxisLabels={continuousJointAxisLabels}
                        continuousJointWidthsCm={continuousJointWidthsCm}
                        stackedElevationRows={stackedElevationRows}
                        allBeamDesigns={allBeamDesigns}
                        storyOrder={storyOrder}
                        sectionSheetIndex={safeSectionSheetIndex}
                        onChangeSectionSheetIndex={setSectionSheetIndex}
                        sectionScopeLabel={sectionScopeLabel}
                        params={params}
                        modelName={model.metadata.name}
                        sheetSize={sheetSize}
                        onChangeSheetSize={setSheetSize}
                        drawingScale={drawingScale}
                        onChangeDrawingScale={setDrawingScale}
                        beamStyle={inlineBeamStyle}
                        onChangeBeamStyle={setInlineBeamStyle}
                        beamViewMode={beamViewMode}
                        onChangeBeamViewMode={setBeamViewMode}
                        onOpenDetailingSettings={(tab) => {
                          setDetailingSettingsTab(tab);
                          setIsDetailingSettingsOpen(true);
                        }}
                        cadEdits={cadEditsByFrame[activeSheetCadKey] ?? EMPTY_CAD_SHEET_EDITS}
                        onChangeCadEdits={(nextEdits) => {
                          if (!activeSheetCadKey) return;
                          setCadEditsByFrame((prev) => ({ ...prev, [activeSheetCadKey]: nextEdits }));
                        }}
                        onExportDxf={handleExportSingleDxf}
                        canPrev={activeFrameIndex > 0}
                        canNext={activeFrameIndex >= 0 && activeFrameIndex < eligibleFrames.length - 1}
                        onPrevMember={handlePrevMember}
                        onNextMember={handleNextMember}
                        memberPositionText={
                          activeFrameIndex >= 0 ? `${activeFrameIndex + 1} / ${eligibleFrames.length}` : undefined
                        }
                      />
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <BeamElevationCadSvg
                        design={activeDesign}
                        continuousSpans={continuousBeamSpans}
                        continuousJointSupports={continuousJointSupports}
                        continuousJointLabels={continuousJointLabels}
                        continuousJointAxisLabels={continuousJointAxisLabels}
                        continuousJointWidthsCm={continuousJointWidthsCm}
                        stackedElevationRows={stackedElevationRows}
                        storyOrder={storyOrder}
                        params={params}
                        beamStyle={inlineBeamStyle}
                        layers={layers}
                      />
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {(() => {
                          const legsL = activeDesign.stirrupLegsLeft ?? activeDesign.stirrupLegs;
                          const legsM = activeDesign.stirrupLegsMid ?? 2;
                          const legsR = activeDesign.stirrupLegsRight ?? activeDesign.stirrupLegs;
                          const midConfined = 2 * activeDesign.h >= activeDesign.lengthCm / 2;
                          const sL = activeDesign.stirrupSpacingLeftCm ?? activeDesign.stirrupSpacingEndCm;
                          const sM = activeDesign.stirrupSpacingMidCm;
                          const sR = activeDesign.stirrupSpacingRightCm ?? activeDesign.stirrupSpacingEndCm;
                          const dM = activeDesign.stirrupBar.metricName;
                          return (
                            <>
                              <BeamSectionSvg
                                b={activeDesign.b}
                                h={activeDesign.h}
                                cover={params.cover}
                                stirrupDb={activeDesign.stirrupBar.db}
                                stirrupLegs={legsL}
                                inConfinementZone={true}
                                zone={activeDesign.zones.left}
                                title="起點斷面（左端 I）"
                                stirrupNote={legsL >= 3 ? `${dM}@${sL}cm (${legsL}肢)` : `${dM}@${sL}cm`}
                                drawingScale={drawingScale}
                                layers={layers}
                              />
                              <BeamSectionSvg
                                b={activeDesign.b}
                                h={activeDesign.h}
                                cover={params.cover}
                                stirrupDb={activeDesign.stirrupBar.db}
                                stirrupLegs={legsM}
                                inConfinementZone={midConfined}
                                zone={activeDesign.zones.mid}
                                title="中點斷面（跨中 M）"
                                stirrupNote={legsM >= 3 ? `${dM}@${sM}cm (${legsM}肢)` : `${dM}@${sM}cm`}
                                drawingScale={drawingScale}
                                layers={layers}
                              />
                              <BeamSectionSvg
                                b={activeDesign.b}
                                h={activeDesign.h}
                                cover={params.cover}
                                stirrupDb={activeDesign.stirrupBar.db}
                                stirrupLegs={legsR}
                                inConfinementZone={true}
                                zone={activeDesign.zones.right}
                                title="終點斷面（右端 J）"
                                stirrupNote={legsR >= 3 ? `${dM}@${sR}cm (${legsR}肢)` : `${dM}@${sR}cm`}
                                drawingScale={drawingScale}
                                layers={layers}
                              />
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </div>

                {/* Detailed Taiwan 112 Code §18.4.5 Column Stirrup & Crosstie Calculation Breakdown */}
                {activeDesign.kind === 'column' && activeDesign.clause1845 && (() => {
                  const c18 = activeDesign.clause1845;
                  const midSt = getColumnMidZoneStirrup(activeDesign);
                  const fcVal = activeDesign.fc ?? params.fc;
                  const fyVal = activeDesign.fy ?? params.fy;
                  const fytVal = activeDesign.fyt ?? params.fyt;
                  const explainSkip = (
                    canSkip: boolean,
                    reason?: 'high_axial_or_fc' | 'clear_gt_15' | 'hx_gt_limit'
                  ): string => {
                    if (canSkip) return '可隔根支撐（淨距 ≤ 15cm 且 2·s_ctc ≤ 35cm）';
                    if (reason === 'high_axial_or_fc') return '須每根支撐（觸發 §18.4.5.2(f) 高軸力／高強度）';
                    if (reason === 'clear_gt_15') return '須每根支撐（主筋淨間距 > 15.0 cm，§25.7.2.3）';
                    return `須每根支撐（隔根中心距 2·s_ctc > ${c18.hxLimitEndCm} cm）`;
                  };
                  const faceRows = [
                    { axisLabel: 'X 向面（柱寬 b → 決定 Y 向垂直肢）', face: c18.xFace, legDir: 'Y向肢' },
                    { axisLabel: 'Y 向面（柱深 h → 決定 X 向水平肢）', face: c18.yFace, legDir: 'X向肢' },
                  ];

                  return (
                    <div className="rounded-lg bg-[#111827] border border-slate-800/90 overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h2 className="text-sm font-semibold text-slate-100">
                            規範 §18.4.5 柱箍筋與繫筋詳細配筋計算（主筋中心距・淨間距・圍束檢核）
                          </h2>
                          <span
                            className={`text-[10.5px] font-mono px-2 py-0.5 rounded border ${
                              c18.isHighAxialOrFc
                                ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
                                : 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                            }`}
                          >
                            {c18.isHighAxialOrFc
                              ? `§18.4.5.2(f) 高軸力/高強度（每根支撐・hx ≤ 20 cm）`
                              : `§18.4.5.2(e) 一般圍束（隔根支撐・淨距 ≤ 15 cm・hx ≤ 35 cm）`}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-slate-400">
                          軸力比 Pu/(Ag·f&apos;c) = {c18.axialLoadRatio.toFixed(3)} · f&apos;c={fcVal} · fy={fyVal} · fyt={fytVal} kgf/cm²
                        </span>
                      </div>

                      <div className="p-4 space-y-4 text-xs">
                        {/* Step 1: Main Bar Center-to-Center & Clear Spacing */}
                        <div className="rounded-md bg-[#0b101b] border border-slate-800/80 p-3.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-cyan-300">
                              步驟 1｜外排主筋中心距 (s_ctc) 與主筋淨間距 (s_clr) 詳細計算
                            </span>
                            <span className="text-[11px] font-mono text-slate-400">
                              c={c18.coverCm}cm · ds={activeDesign.stirrupBar.db}cm · db={activeDesign.mainBar.db}cm · r_i={c18.xFace.stirrupBendRadiusCm}cm · δ_bend={c18.xFace.bendInsetCm}cm (§25.3.2)
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            L_ctc = B − 2·(c + ds + δ_bend + db/2) ， s_ctc = L_ctc / (n − 1) ， s_clr = s_ctc − db （§25.2.3 最小淨距限值 ≥ {activeDesign.reqBarClearSpacingCm?.toFixed(2) ?? '4.00'} cm）
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse font-mono tabular-nums text-[11.5px]">
                              <thead>
                                <tr className="border-b border-slate-800 text-slate-400">
                                  <th className="py-1.5 pr-3">斷面方向</th>
                                  <th className="py-1.5 px-2 text-right">邊長 / 支數</th>
                                  <th className="py-1.5 px-2 text-right">角筋中心距 L_ctc</th>
                                  <th className="py-1.5 px-2 text-right text-cyan-300">主筋中心距 s_ctc</th>
                                  <th className="py-1.5 px-2 text-right text-amber-300">主筋淨間距 s_clr</th>
                                  <th className="py-1.5 pl-2 text-right">隔根中心距 2·s_ctc</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                                {faceRows.map(({ axisLabel, face }) => (
                                  <tr key={`s1-${axisLabel}`}>
                                    <td className="py-1.5 pr-3 font-sans text-slate-300">{axisLabel}</td>
                                    <td className="py-1.5 px-2 text-right">
                                      {face.faceDimCm} cm / {face.outerBarCount} 支
                                    </td>
                                    <td className="py-1.5 px-2 text-right">{face.ctcSpanCm.toFixed(2)} cm</td>
                                    <td className="py-1.5 px-2 text-right font-semibold text-cyan-300">
                                      {face.adjacentCtcCm.toFixed(2)} cm
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-semibold text-amber-300">
                                      {face.adjacentClearCm.toFixed(2)} cm
                                    </td>
                                    <td className="py-1.5 pl-2 text-right">{face.alternateCtcCm.toFixed(2)} cm</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Step 2: §18.4.5.2 & §18.4.5.5 Crosstie Legs Decision */}
                        <div className="rounded-md bg-[#0b101b] border border-slate-800/80 p-3.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-emerald-300">
                              步驟 2｜規範 §18.4.5.2（端部圍束區 lo）與 §18.4.5.5／§25.7.2.3（中央區）繫筋肢數判定
                            </span>
                            <span className="text-[11px] font-mono text-slate-400">
                              端部 hx 限值 ≤ {c18.hxLimitEndCm.toFixed(0)} cm · 無支承淨距限值 ≤ 15.0 cm
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse font-mono tabular-nums text-[11.5px]">
                              <thead>
                                <tr className="border-b border-slate-800 text-slate-400">
                                  <th className="py-1.5 pr-3">方向</th>
                                  <th className="py-1.5 px-2">端部支撐判定 (§{c18.lateralSupportClause})</th>
                                  <th className="py-1.5 px-2 text-right">端部需求/實配</th>
                                  <th className="py-1.5 px-2 text-right">端部 hx / 淨距</th>
                                  <th className="py-1.5 px-2 text-right">中央需求/實配</th>
                                  <th className="py-1.5 pl-2 text-right">中央 hx / 淨距</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                                {faceRows.map(({ axisLabel, face, legDir }) => (
                                  <tr key={`s2-${axisLabel}`}>
                                    <td className="py-1.5 pr-3 font-sans text-slate-300 whitespace-nowrap">
                                      {legDir}
                                    </td>
                                    <td className="py-1.5 px-2 font-sans text-slate-300">
                                      {explainSkip(face.canSkipAlternateEnd, face.endSkipBlockedReason)}
                                      <span className="ml-1.5 font-mono text-[10.5px] text-slate-400">
                                        [支撐索引: {face.supportedIndicesEnd.map((i) => i + 1).join(',')}]
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-right text-amber-300">
                                      {face.minLegsEnd} / {face.providedLegsEnd} 肢
                                    </td>
                                    <td className="py-1.5 px-2 text-right">
                                      <span className={face.endPassed ? 'text-emerald-400' : 'text-red-400'}>
                                        {face.hasCrosstieEnd ? `${face.hxEndCm.toFixed(1)}` : '無 hx'} / {face.maxUnsupClearEndCm.toFixed(1)} cm
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-right text-sky-300">
                                      {face.minLegsMid} / {face.providedLegsMid} 肢
                                    </td>
                                    <td className="py-1.5 pl-2 text-right">
                                      <span className={face.midPassed ? 'text-emerald-400' : 'text-red-400'}>
                                        {face.hasCrosstieMid ? `${face.hxMidCm.toFixed(1)}` : '無 hx'} / {face.maxUnsupClearMidCm.toFixed(1)} cm
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Step 3 & Step 4 side-by-side */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          <div className="rounded-md bg-[#0b101b] border border-slate-800/80 p-3.5 space-y-1.5 font-mono tabular-nums text-[11.5px]">
                            <div className="font-sans font-semibold text-amber-300 mb-1">
                              步驟 3｜§18.4.5.1 圍束長度 lo 與 §18.4.5.3 / §18.4.5.5 箍筋間距規定
                            </div>
                            <div className="text-slate-300">
                              lo = max(柱深 {c18.loMinSectionCm}, Ln/6={c18.loMinSpanCm}, 45) →{' '}
                              <span className="text-amber-300 font-semibold">{c18.loCm} cm</span>
                            </div>
                            <div className="text-slate-300">
                              {c18.s0FormulaCm !== undefined ? (
                                <>
                                  so,x ={' '}
                                  <span className="text-slate-100">
                                    {c18.s0XCm !== undefined ? c18.s0XCm.toFixed(3) : '無(僅外箍筋)'}
                                  </span>{' '}
                                  · so,y ={' '}
                                  <span className="text-slate-100">
                                    {c18.s0YCm !== undefined ? c18.s0YCm.toFixed(3) : '無(僅外箍筋)'}
                                  </span>{' '}
                                  → so ={' '}
                                  <span className="text-slate-100 font-semibold">
                                    {c18.s0FormulaCm.toFixed(3)} cm
                                  </span>
                                </>
                              ) : (
                                <>
                                  僅外箍筋（無繫筋，無 hx）→{' '}
                                  <span className="text-slate-100 font-semibold">so 不適用（上限 15.000 cm）</span>
                                </>
                              )}
                            </div>
                            <div className="text-slate-300">
                              §18.4.5.3 端區上限 s_18453 = min(min(b,h)/4={c18.sMaxQuarterDimCm.toFixed(2)}, {c18.dbMultiplier}db={c18.sMaxDbCm.toFixed(2)}, {c18.s0FormulaCm !== undefined ? `so=${c18.s0FormulaCm.toFixed(3)}` : '15.00(無hx)'}) ={' '}
                              <span className="text-amber-300 font-semibold">{c18.sMaxEndCm.toFixed(3)} cm</span>
                            </div>
                            <div className="text-slate-300">
                              §18.4.5.5 中央區上限 s_mid,max = min(15, {c18.dbMultiplier}db={c18.sMaxDbCm.toFixed(2)}) ={' '}
                              <span className="text-slate-100 font-semibold">{c18.sMaxMidCm.toFixed(2)} cm</span>
                              {' → 實配 '}
                              <span className="text-sky-300 font-semibold">
                                {midSt.stirrupBar.size}@{midSt.spacingCm}cm
                              </span>
                            </div>
                          </div>

                          <div className="rounded-md bg-[#0b101b] border border-slate-800/80 p-3.5 space-y-1.5 font-mono tabular-nums text-[11.5px]">
                            <div className="font-sans font-semibold text-purple-300 mb-1">
                              步驟 4｜§18.4.5.4（表 18.4.5.4）圍束區箍筋間距 S 雙向反求與控制值
                            </div>
                            <div className="text-slate-400">
                              Ag={activeDesign.ag} · Ach={c18.achCm2} cm² · bc,x={c18.bcXCm} · bc,y={c18.bcYCm} cm · Ash,x={c18.ashXCm2.toFixed(2)} ({activeDesign.legsX}肢) · Ash,y={c18.ashYCm2.toFixed(2)} cm² ({activeDesign.legsY}肢)
                            </div>
                            <div className="text-slate-300">
                              s_max1 = Ash / [0.3·bc·(f&apos;c/fyt)·(Ag/Ach−1)] →{' '}
                              X={c18.sMax1XCm.toFixed(3)} · Y={c18.sMax1YCm.toFixed(3)} →{' '}
                              <span className="text-purple-200 font-semibold">
                                s_max1 = min = {c18.sMax1Cm.toFixed(3)} cm
                              </span>
                            </div>
                            <div className="text-slate-300">
                              s_max2 = Ash / [0.09·bc·(f&apos;c/fyt)] →{' '}
                              X={c18.sMax2XCm.toFixed(3)} · Y={c18.sMax2YCm.toFixed(3)} →{' '}
                              <span className="text-purple-200 font-semibold">
                                s_max2 = min = {c18.sMax2Cm.toFixed(3)} cm
                              </span>
                            </div>
                            {c18.sMax3Cm !== undefined && c18.sMax3XCm !== undefined && c18.sMax3YCm !== undefined ? (
                              <div className="text-amber-300">
                                s_max3 = Ash / [0.2·kf·kn·(Pu/(fyt·Ach))·bc] (kf={c18.kf}, nl={c18.nl}, kn={c18.kn}) → X={c18.sMax3XCm.toFixed(3)} · Y={c18.sMax3YCm.toFixed(3)} →{' '}
                                <span className="font-semibold">s_max3 = {c18.sMax3Cm.toFixed(3)} cm</span>
                              </div>
                            ) : (
                              <div className="text-slate-400">
                                kf={c18.kf} · nl={c18.nl} 支 → kn={c18.kn}（未達高軸力/高強度門檻，s_max,Ash = min(s_max1, s_max2) ={' '}
                                <span className="text-slate-200">{c18.sMaxAshCm.toFixed(3)} cm</span>）
                              </div>
                            )}
                            <div className="pt-1 border-t border-slate-800/80 text-slate-200">
                              圍束區控制間距 s_max = min(步驟3 {c18.sMaxEndCm.toFixed(3)}, 步驟4 {c18.sMaxAshCm.toFixed(3)}) ={' '}
                              <span className="text-amber-300 font-semibold">{c18.sMaxGovEndCm.toFixed(3)} cm</span>
                              {' → 實配 '}
                              <span
                                className={
                                  activeDesign.stirrupSpacingEndCm <= c18.sMaxGovEndCm + 0.05
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-red-400 font-semibold'
                                }
                              >
                                {activeDesign.stirrupBar.size}@{activeDesign.stirrupSpacingEndCm}cm (
                                {activeDesign.stirrupSpacingEndCm <= c18.sMaxGovEndCm + 0.05 ? 'OK' : 'NG'})
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Taiwan Concrete Code Verification Calculation Table */}
                <div className="rounded-lg bg-[#111827] border border-slate-800/90 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">
                      《建築物混凝土結構設計規範》條文檢核計算摘要
                    </h2>
                    <span className="text-xs font-mono text-slate-400">
                      f&apos;c={activeDesign.fc ?? params.fc} · fy={activeDesign.fy ?? params.fy} · fys={activeDesign.fyt ?? params.fyt} kgf/cm² · {params.seismicClass}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#0b101b] border-b border-slate-800 text-[11px] font-medium text-slate-400">
                          <th className="py-2.5 px-4">規範條文</th>
                          <th className="py-2.5 px-4">檢核項目</th>
                          <th className="py-2.5 px-4 text-right">規範需求 / 限值</th>
                          <th className="py-2.5 px-4 text-right">實配計算值</th>
                          <th className="py-2.5 px-4 text-right">檢核結果</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 text-xs">
                        {activeDesign.checks.map((chk, idx) => (
                          <tr key={idx} className="hover:bg-slate-800/35">
                            <td className="py-2.5 px-4 font-mono text-sky-300 whitespace-nowrap">
                              {chk.clause}
                            </td>
                            <td className="py-2.5 px-4 text-slate-200">{chk.title}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                              {chk.requirement}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100">
                              {chk.provided}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-medium ${
                                chk.passed ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {chk.passed ? '合格' : '須調整斷面'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-lg bg-[#111827] border border-slate-800 p-12 text-center text-sm text-slate-400">
                目前模型無可配筋之梁柱構件。
              </div>
            )}
          </div>
        </div>
      </div>
      <BeamDetailingSettingsModal
        isOpen={isDetailingSettingsOpen}
        onClose={() => setIsDetailingSettingsOpen(false)}
        initialTab={detailingSettingsTab}
        settings={params.beamDetailing ?? DEFAULT_BEAM_DETAILING_SETTINGS}
        onSave={(nextSettings, savedTab) => {
          setParams((p) => ({ ...p, beamDetailing: nextSettings }));
          setInlineBeamStyle(savedTab);
        }}
      />
    </div>
  );
};
