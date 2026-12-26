import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Eye,
  Folder,
  FolderOpen,
  Layers,
  LayoutGrid,
  ListTree,
  Maximize2,
  Minus,
  Plus,
  Rows3,
  Search,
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
import { generateBatchRebarDxf, generateSingleMemberDxf } from '../utils/dxfGenerator';
import { buildDrawingCatalog } from '../utils/drawingCatalog';
import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  BeamZoneRebar,
  buildColumnToColumnBeamChain,
  buildMergedStoryBeamDesigns,
  buildRebarDesignFromMidas,
  buildStackedBeamElevationRows,
  ColumnRebarDesignResult,
  computeGirderCutoffPlan,
  ConcreteDesignParams,
  DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM,
  designMemberRebar,
  findContinuousBeamChain,
  getGoverningEnvelopeResults,
  isTopRoofStory,
  STIRRUP_SPACING_CANDIDATES_CM,
} from '../utils/twConcreteCode';
import {
  ColumnScheduleCadView,
  FrameElevationCadView,
  GeneralNotesCadView,
  StructuralPlanCadView,
} from './CadDrawingViews';
import {
  buildBeamSectionSheets,
  CadSheetEdits,
  DEFAULT_RC05_LAYERS,
  EMPTY_CAD_SHEET_EDITS,
  RC05_DRAWING_SCALES,
  RC05_SHEET_FRAMES,
  Rc05BeamStyle,
  Rc05BeamViewMode,
  Rc05DrawingScale,
  Rc05RebarSheetSvg,
  Rc05SheetSize,
} from './Rc05RebarSheetSvg';
import { RebarPreviewModal } from './RebarPreviewModal';

interface RebarDetailingViewProps {
  model: StructuralModel;
  selectedFrameId: string | null;
  onSelectFrame: (frameId: string) => void;
  onLocateIn3D: (frameId: string) => void;
  onSwitchToRcDemo?: () => void;
  concreteParams: ConcreteDesignParams;
  onChangeConcreteParams: React.Dispatch<React.SetStateAction<ConcreteDesignParams>>;
  rebarSourceMode: 'midas' | 'recalc';
  onChangeRebarSourceMode: (mode: 'midas' | 'recalc') => void;
  midasRebarSortMode?: MidasRebarSortMode;
  onChangeMidasRebarSortMode?: (mode: MidasRebarSortMode) => void;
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
  zone: BeamZoneRebar;
  stirrupNote: string;
  layers: CadLayerVisibility;
}> = ({ b, h, cover, stirrupDb, zone, stirrupNote, layers }) => {
  const pad = 34;
  const maxDim = Math.max(b, h, 70);
  const scale = 128 / maxDim;
  const drawW = b * scale;
  const drawH = h * scale;
  const svgW = drawW + pad * 2;
  const svgH = drawH + pad * 2 + 24;
  const ox = pad;
  const oy = pad;

  const inset = (cover + stirrupDb / 2) * scale;
  const rTop = Math.max(2.6, (zone.topBar.db / 2) * scale);
  const rBot = Math.max(2.6, (zone.botBar.db / 2) * scale);

  const renderRow = (count: number, yPx: number, db: number, rPx: number) => {
    if (count <= 0) return null;
    const xStart = ox + (cover + stirrupDb + db / 2) * scale;
    const xEnd = ox + (b - cover - stirrupDb - db / 2) * scale;
    return Array.from({ length: count }).map((_, i) => {
      const cx = count > 1 ? xStart + ((xEnd - xStart) * i) / (count - 1) : ox + drawW / 2;
      return (
        <circle
          key={i}
          cx={cx}
          cy={yPx}
          r={rPx}
          fill="#22d3ee"
          stroke="#083344"
          strokeWidth="0.9"
        />
      );
    });
  };

  const yTop1 = oy + (cover + stirrupDb + zone.topBar.db / 2) * scale;
  const yTop2 = yTop1 + Math.max(8, zone.topBar.db * 2.1 * scale);
  const yBot1 = oy + drawH - (cover + stirrupDb + zone.botBar.db / 2) * scale;
  const yBot2 = yBot1 - Math.max(8, zone.botBar.db * 2.1 * scale);

  return (
    <div className="rounded-md bg-[#070b12] border border-slate-800/90 p-3 flex flex-col items-center">
      <div className="text-xs font-semibold text-slate-200 mb-1">{zone.zoneName}</div>
      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[215px] h-auto select-none">
        {/* Concrete Outline */}
        {layers.conc && (
          <rect
            x={ox}
            y={oy}
            width={drawW}
            height={drawH}
            fill="#0f172a"
            fillOpacity="0.65"
            stroke="#e2e8f0"
            strokeWidth="1.6"
          />
        )}

        {/* Closed Seismic Stirrup + 135 deg hook */}
        {layers.stirrup && (
          <g stroke="#22c55e" strokeWidth="1.4" fill="none">
            <rect
              x={ox + inset}
              y={oy + inset}
              width={Math.max(4, drawW - inset * 2)}
              height={Math.max(4, drawH - inset * 2)}
              rx="3"
            />
            <line
              x1={ox + drawW - inset}
              y1={oy + inset}
              x2={ox + drawW - inset - 8}
              y2={oy + inset + 8}
            />
            <line
              x1={ox + drawW - inset - 2}
              y1={oy + inset + 2}
              x2={ox + drawW - inset - 10}
              y2={oy + inset + 6}
            />
          </g>
        )}

        {/* Main Longitudinal Bars */}
        {layers.main && (
          <g>
            {renderRow(zone.topLayers[0], yTop1, zone.topBar.db, rTop)}
            {renderRow(zone.topLayers[1], yTop2, (zone.topBar2 || zone.topBar).db, rTop)}
            {renderRow(zone.botLayers[0], yBot1, zone.botBar.db, rBot)}
            {renderRow(zone.botLayers[1], yBot2, (zone.botBar2 || zone.botBar).db, rBot)}
          </g>
        )}

        {/* Dimension Lines */}
        {layers.dim && (
          <g stroke="#facc15" strokeWidth="0.9">
            {/* Width b */}
            <line x1={ox} y1={oy + drawH + 14} x2={ox + drawW} y2={oy + drawH + 14} />
            <line x1={ox} y1={oy + drawH + 3} x2={ox} y2={oy + drawH + 18} />
            <line x1={ox + drawW} y1={oy + drawH + 3} x2={ox + drawW} y2={oy + drawH + 18} />
            {/* Depth h */}
            <line x1={ox - 14} y1={oy} x2={ox - 14} y2={oy + drawH} />
            <line x1={ox - 18} y1={oy} x2={ox - 3} y2={oy} />
            <line x1={ox - 18} y1={oy + drawH} x2={ox - 3} y2={oy + drawH} />
          </g>
        )}

        {/* CAD Text Annotations */}
        {layers.text && (
          <g fontFamily="JetBrains Mono, monospace" fontSize="9.5">
            <text x={ox + drawW / 2} y={oy + drawH + 26} textAnchor="middle" fill="#facc15">
              b={b}
            </text>
            <text
              x={ox - 18}
              y={oy + drawH / 2 + 3}
              textAnchor="end"
              fill="#facc15"
            >
              {h}
            </text>
            <text x={ox + drawW / 2} y={oy - 10} textAnchor="middle" fill="#38bdf8">
              上{' '}
              {zone.topLayers[1] > 0
                ? `${zone.topLayers[0]}-${zone.topBar.metricName}/${zone.topLayers[1]}-${(zone.topBar2 || zone.topBar).metricName}`
                : `${zone.topCount}-${zone.topBar.metricName}`}
            </text>
            <text x={ox + drawW / 2} y={oy + drawH + 41} textAnchor="middle" fill="#22d3ee">
              下{' '}
              {zone.botLayers[1] > 0
                ? `${zone.botLayers[0]}-${zone.botBar.metricName}/${zone.botLayers[1]}-${(zone.botBar2 || zone.botBar).metricName}`
                : `${zone.botCount}-${zone.botBar.metricName}`}
            </text>
          </g>
        )}
      </svg>

      <div className="w-full mt-2 pt-2 border-t border-slate-800/80 space-y-1 text-[11px] font-mono tabular-nums text-slate-400">
        <div className="flex justify-between">
          <span>上層 As (需/配)</span>
          <span className="text-slate-200">
            {zone.asTopReq.toFixed(1)} / {zone.topProvided.toFixed(1)} cm²
          </span>
        </div>
        <div className="flex justify-between">
          <span>下層 As (需/配)</span>
          <span className="text-slate-200">
            {zone.asBotReq.toFixed(1)} / {zone.botProvided.toFixed(1)} cm²
          </span>
        </div>
        <div className="flex justify-between">
          <span>箍筋配置</span>
          <span className="text-emerald-400">{stirrupNote}</span>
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
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
  storyOrder?: string[];
  params: ConcreteDesignParams;
  layers: CadLayerVisibility;
}> = ({
  design,
  continuousSpans,
  continuousJointSupports,
  continuousJointLabels,
  continuousJointWidthsCm,
  stackedElevationRows,
  storyOrder,
  params,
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
  const rowHeight = 215;
  const height = Math.max(230, rows.length * rowHeight + 16);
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
            : `梁縱斷面配筋圖 · ${design.story} ${design.label} (${design.b}x${design.h}, ${design.lengthCm} cm)`}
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
          const beamY = Math.round(rIdx * rowHeight + 56);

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
            const endCm = Math.min(sp.endZoneLengthCm, Math.floor(spLen * 0.42));
            const endPx = Math.max(Math.min(spW * 0.28, 56), Math.min(spW * 0.36, endCm * scaleX));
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
          const topInsetL2 = topInsetL1 + 3.2;
          const botInsetL1 = baseInsetL;
          const botInsetL2 = botInsetL1 + 3.2;
          const topInsetR1 = Math.abs(sR) > 0.01 ? baseInsetR + 2.4 : baseInsetR;
          const topInsetR2 = topInsetR1 + 3.2;
          const botInsetR1 = baseInsetR;
          const botInsetR2 = botInsetR1 + 3.2;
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

          const cutoffPlans = computeGirderCutoffPlan(row.spans, jSup, params, {
            leftContinues: rowLeftCont,
            rightContinues: rowRightCont,
          });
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
                      <line x1={xa} y1={yD + (isTop ? 7 : -7)} x2={xa} y2={yD} stroke="#00ff00" strokeWidth="0.8" />
                      <line x1={xb} y1={yD + (isTop ? 7 : -7)} x2={xb} y2={yD} stroke="#00ff00" strokeWidth="0.8" />
                      <line x1={xa} y1={yD} x2={xb} y2={yD} stroke="#00ff00" strokeWidth="0.85" />
                      <circle cx={xa} cy={yD} r={1.5} fill="#00ff00" />
                      <circle cx={xb} cy={yD} r={1.5} fill="#00ff00" />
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
                  const x0 = sb.x + 1;
                  const x1 = sb.x + sb.endPx;
                  const x2 = sb.x + sb.w - sb.endPx;
                  const x3 = sb.x + sb.w - 1;
                  const yMid = beamY + beamH / 2;
                  const dM = sb.span.stirrupBar.metricName;
                  const sL = Math.max(1, sb.span.stirrupSpacingLeftCm ?? sb.span.stirrupSpacingEndCm);
                  const sR = Math.max(1, sb.span.stirrupSpacingRightCm ?? sb.span.stirrupSpacingEndCm);
                  const sM = Math.max(1, sb.span.stirrupSpacingMidCm);
                  const nL = Math.max(1, Math.ceil(Math.max(0, sb.endCm - 5) / sL) + 1);
                  const nR = Math.max(1, Math.ceil(Math.max(0, sb.endCm - 5) / sR) + 1);
                  const zones = [
                    { xa: x0, xb: x1, lbl: `${nL}-${dM}@${sL}` },
                    { xa: x1, xb: x2, lbl: `${dM}@${sM}` },
                    { xa: x2, xb: x3, lbl: `${nR}-${dM}@${sR}` },
                  ];
                  return (
                    <g key={`cst-${si}`}>
                      {[x0, x1, x2, x3].map((dx, di) => (
                        <g key={di}>
                          <line x1={dx} y1={yTop1} x2={dx} y2={yBot1} stroke="#00ff00" strokeWidth="0.95" />
                          <circle cx={dx} cy={yMid} r={1.8} fill="#00ff00" />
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
                  const titleText = `${sb.span.story} ${sb.span.label} (${sb.span.b}x${sb.span.h})`;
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
  // 1. Cross-Section SVG geometry
  const maxDim = Math.max(design.b, design.h, 60);
  const scale = 170 / maxDim;
  const drawW = design.b * scale;
  const drawH = design.h * scale;
  const pad = 42;
  const svgW = drawW + pad * 2;
  const svgH = drawH + pad * 2;
  const inset = (params.cover + design.stirrupBar.db / 2) * scale;
  const barR = Math.max(3, (design.mainBar.db / 2) * scale);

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
        <div className="w-full flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-200">
            柱斷面配筋詳圖 · {design.label} ({design.sectionLabel})
          </span>
          <span className="text-[11px] font-mono text-sky-300">
            {design.totalBars}-{design.mainBar.size} (ρ={(design.rhoG * 100).toFixed(2)}%)
          </span>
        </div>

        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[265px] h-auto select-none">
          {layers.conc && (
            <rect
              x={pad}
              y={pad}
              width={drawW}
              height={drawH}
              fill="#0f172a"
              fillOpacity="0.7"
              stroke="#e2e8f0"
              strokeWidth="1.6"
            />
          )}

          {layers.stirrup && (
            <g stroke="#22c55e" strokeWidth="1.4" fill="none">
              <rect
                x={pad + inset}
                y={pad + inset}
                width={Math.max(4, drawW - inset * 2)}
                height={Math.max(4, drawH - inset * 2)}
                rx="4"
              />
              {/* Interior Crossties */}
              {design.legsX >= 3 && (
                <line
                  x1={pad + inset}
                  y1={pad + drawH / 2}
                  x2={pad + drawW - inset}
                  y2={pad + drawH / 2}
                />
              )}
              {design.legsY >= 3 && (
                <line
                  x1={pad + drawW / 2}
                  y1={pad + inset}
                  x2={pad + drawW / 2}
                  y2={pad + drawH - inset}
                />
              )}
              {/* 135-deg seismic hook */}
              <line
                x1={pad + drawW - inset}
                y1={pad + inset}
                x2={pad + drawW - inset - 10}
                y2={pad + inset + 10}
              />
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
                  stroke="#083344"
                  strokeWidth="1"
                />
              ))}
            </g>
          )}

          {layers.dim && (
            <g stroke="#facc15" strokeWidth="0.95">
              <line x1={pad} y1={pad + drawH + 16} x2={pad + drawW} y2={pad + drawH + 16} />
              <line x1={pad} y1={pad + drawH + 4} x2={pad} y2={pad + drawH + 20} />
              <line x1={pad + drawW} y1={pad + drawH + 4} x2={pad + drawW} y2={pad + drawH + 20} />

              <line x1={pad - 16} y1={pad} x2={pad - 16} y2={pad + drawH} />
              <line x1={pad - 20} y1={pad} x2={pad - 4} y2={pad} />
              <line x1={pad - 20} y1={pad + drawH} x2={pad - 4} y2={pad + drawH} />
            </g>
          )}

          {layers.text && (
            <g fontFamily="JetBrains Mono, monospace" fontSize="10">
              <text x={pad + drawW / 2} y={pad + drawH + 31} textAnchor="middle" fill="#facc15">
                b = {design.b} cm
              </text>
              <text x={pad - 20} y={pad + drawH / 2 + 3} textAnchor="end" fill="#facc15">
                {design.h}
              </text>
              <text x={pad + drawW / 2} y={pad - 12} textAnchor="middle" fill="#22c55e">
                圍束區 lo={design.loCm}cm · {design.stirrupBar.size}@{design.stirrupSpacingEndCm}cm
              </text>
            </g>
          )}
        </svg>

        <div className="w-full mt-2 pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-slate-400">
          <div>
            配置主筋：<span className="text-slate-100">{design.totalBars}-{design.mainBar.size} ({design.astProvided} cm²)</span>
          </div>
          <div>
            箍筋肢數：<span className="text-emerald-400">{design.legsX}×{design.legsY} 肢 (hx={design.hxCm}cm)</span>
          </div>
          <div>
            端區圍束：<span className="text-slate-100">{design.stirrupBar.size}@{design.stirrupSpacingEndCm}cm (lo={design.loCm}cm)</span>
          </div>
          <div>
            中央區間距：<span className="text-slate-100">{design.stirrupBar.size}@{design.stirrupSpacingMidCm}cm</span>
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
  onSwitchToRcDemo,
  concreteParams: params,
  onChangeConcreteParams: setParams,
  rebarSourceMode,
  onChangeRebarSourceMode: setRebarSourceMode,
  midasRebarSortMode = 'property',
  onChangeMidasRebarSortMode,
}) => {
  const [sidebarMode, setSidebarMode] = useState<'tree' | 'member'>('tree');
  const [selectedDrawingId, setSelectedDrawingId] = useState<string>('');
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
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [inlineDrawingMode, setInlineDrawingMode] = useState<'rc05' | 'classic'>('rc05');
  const [inlineBeamStyle, setInlineBeamStyle] = useState<Rc05BeamStyle>('girder');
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
    () => buildDrawingCatalog(model, activeResults, rebarSourceMode, params, midasRebarSortMode),
    [model, activeResults, rebarSourceMode, params, midasRebarSortMode]
  );

  // Ensure selectedDrawingId always points to a valid node in the current model's catalog
  const validDrawingIds = useMemo(() => {
    const ids = new Set<string>(['general']);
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
  // column-to-column bays (Ln = clear span between columns), and resolve actual column widths & IDs
  const continuousBeamData = useMemo<{
    activeBay: BeamRebarDesignResult | null;
    spans?: BeamRebarDesignResult[];
    jointSupports: boolean[];
    jointLabels: Array<string | null>;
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
  const continuousJointWidthsCm = continuousBeamData?.jointWidthsCm;

  const storyOrder = useMemo(() => model.stories.map((s) => s.name), [model.stories]);

  // Multi-story stacked continuous beam elevation rows:
  // - In tree mode on a girder/secondary schedule sheet, strictly use that sheet's exact rows.
  // - In member search mode, when a specific story is selected, strictly display THAT exact story (no +1 offset).
  const stackedElevationRows = useMemo<BeamElevationRowData[] | undefined>(() => {
    if (sidebarMode === 'tree' && activeBeamScheduleSheet) {
      return activeBeamScheduleSheet.rows.length > 0 ? activeBeamScheduleSheet.rows : undefined;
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
  const activeSectionPage = sectionSheets[safeSectionSheetIndex] ?? null;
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

  const isSteelModel =
    model.metadata.source !== 'midas' &&
    !model.metadata.designCode.includes('ACI') &&
    !model.metadata.designCode.includes('TWN-USD') &&
    !model.metadata.designCode.includes('混凝土') &&
    !model.metadata.name.includes('RC');

  const handleExportSingleDxf = () => {
    if (!activeDesign) return;
    const dxfContent = generateSingleMemberDxf(
      activeDesign,
      params,
      continuousBeamSpans,
      activeDesign.kind === 'beam' && beamViewMode === 'sections'
        ? { mode: 'sections', allBeamDesigns, storyOrder }
        : {
            mode: 'elevation',
            storyOrder,
            continuousJointSupports,
            continuousJointLabels,
            continuousJointWidthsCm,
            stackedElevationRows,
          }
    );
    const filename =
      activeDesign.kind === 'beam' && beamViewMode === 'sections'
        ? `${model.metadata.id}_${storyFilter === 'ALL' ? 'ALL' : storyFilter}_Beam_Sections.dxf`
        : `${activeDesign.label}_rebar.dxf`;
    downloadTextFile(filename, dxfContent, 'application/dxf;charset=utf-8');
  };

  const handleExportStoryBatchDxf = () => {
    if (!activeResults) return;
    const targetStory = storyFilter === 'ALL' ? activeFrame?.story || model.stories[0]?.name : storyFilter;
    const storyBeamFrames = model.frames.filter(
      (f) => f.story === targetStory && f.type === 'beam'
    );
    const storyColFrames = model.frames
      .filter((f) => f.story === targetStory && f.type === 'column')
      .slice(0, 8);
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
    const dxfContent = generateBatchRebarDxf(designs, params);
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
    if (frame.type === 'column') {
      setMemberFilter('column');
      const foundCol = drawingCatalog.columnSheets.find((cs) =>
        cs.stacks.some((st) => Object.values(st.byStory).some((e) => e.frame.id === frame.id))
      );
      if (foundCol) {
        setSidebarMode('tree');
        setSelectedDrawingId(foundCol.id);
        return;
      }
    } else if (frame.type === 'beam') {
      setMemberFilter('beam');
      const foundBeamSheet = [...drawingCatalog.girderSheets, ...drawingCatalog.secondaryBeamSheets].find(
        (bs) =>
          bs.rows.some((r) =>
            r.spans.some(
              (sp) => sp.frameId === frame.id || Boolean(sp.mergedFrameIds?.includes(frame.id))
            )
          )
      );
      if (foundBeamSheet) {
        setSidebarMode('tree');
        setSelectedDrawingId(foundBeamSheet.id);
        setInlineBeamStyle(foundBeamSheet.kind);
        setBeamViewMode('elevation');
        return;
      }
    }
    setSidebarMode('member');
    setStoryFilter(frame.story);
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
      <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-5">
        {/* Header & DXF Export Controls */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h1 className="text-xl font-semibold text-slate-100 tracking-tight">
              RC 鋼筋配筋設計與 CAD 詳圖
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {hasMidasRebar
                ? rebarSourceMode === 'midas'
                  ? `已載入 Midas Gen .mgn DesignDB（${model.midasMaterial?.designCode || 'TWN-USD112'} · ${model.midasMaterial?.name || 'RC'}）· 目前採用：${
                      midasRebarSortMode === 'property'
                        ? 'Sorted by Property（依斷面屬性 RcDesignBeamSectTable / RcDesignColumnSectTable）'
                        : 'Sorted by Member（依單支構件 RcDesignBeamTable / RcDesignColumnTable）'
                    }`
                  : `目前切換為「依內力規範重算」（台灣 112 年規範 · ${params.seismicClass}），可隨時切回 Midas .mgn 配筋`
                : `依據台灣《建築物混凝土結構設計規範》（112 年修訂版 · ${params.seismicClass}）由分析內力自動計算配筋並匯出 AutoCAD DXF`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasMidasRebar && (
              <div className="flex flex-wrap items-center gap-1 rounded-md bg-[#111827] p-0.5 border border-slate-700/90">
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
                        : '採用 Midas Gen Sorted by Property（RcDesignBeamSectTable / RcDesignColumnSectTable，同斷面統一配筋，與 MIDAS DShop 一致）'
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    rebarSourceMode === 'midas' && midasRebarSortMode === 'property'
                      ? 'bg-sky-500/20 text-sky-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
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
                        : '採用 Midas Gen Sorted by Member（RcDesignBeamTable / RcDesignColumnTable，保留各構件獨立配筋）'
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    rebarSourceMode === 'midas' && midasRebarSortMode === 'member'
                      ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sorted by Member (依構件)
                </button>
                <span className="h-4 w-px bg-slate-700/80 mx-0.5 hidden sm:inline-block" />
                <button
                  type="button"
                  onClick={() => setRebarSourceMode('recalc')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    rebarSourceMode === 'recalc'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  依內力規範重算
                </button>
              </div>
            )}

            {isSteelModel && onSwitchToRcDemo && (
              <button
                type="button"
                onClick={onSwitchToRcDemo}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                切換至 8F RC 範例大樓
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsPreviewOpen(true)}
              disabled={!activeDesign}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-cyan-500/20 border border-cyan-400/60 text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>配筋圖預覽視窗</span>
            </button>

            <button
              type="button"
              onClick={handleExportStoryBatchDxf}
              disabled={!activeDesign}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#111827] border border-slate-700 text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>匯出本層圖集 DXF</span>
            </button>

            <button
              type="button"
              onClick={handleExportSingleDxf}
              disabled={!activeDesign}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下載構件 CAD (.DXF)</span>
            </button>
          </div>
        </div>

        {/* Conservative Construction Stirrup Spacing Selector Bar */}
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
          return (
            <div className="rounded-lg bg-[#111827] border border-slate-800/90 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-200 whitespace-nowrap">
                  箍筋施工間距 (cm)
                </span>
                <span className="text-[11px] text-slate-400 hidden sm:inline">
                  取保守值向下歸整（例：23→20、13→12）
                </span>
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
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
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
                  慣用 (10/12/15/20/25)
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
                  不歸整 (原值)
                </button>
              </div>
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
                <div className="max-h-[680px] overflow-y-auto py-2 px-2 text-xs select-none font-sans">
                  {/* Root Leaf: 一般事項 */}
                  <button
                    type="button"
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
          <div className="space-y-5">
            {isGeneralNotesView ? (
              <GeneralNotesCadView
                model={model}
                catalog={drawingCatalog}
                params={params}
                onChangeParams={setParams}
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
                      <button
                        type="button"
                        onClick={() => setIsPreviewOpen(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span>放大預覽視窗</span>
                      </button>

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
                        <div className="text-slate-400 pt-0.5">
                          角筋 {activeMidasRebar.cornerBar.number}-{activeMidasRebar.cornerBar.rebarName}
                          {' · '}主軸中筋 {activeMidasRebar.midMajorAxisBar.number}-{activeMidasRebar.midMajorAxisBar.rebarName}
                          {' · '}次軸中筋 {activeMidasRebar.midMinorAxisBar.number}-{activeMidasRebar.midMinorAxisBar.rebarName}
                          {activeMidasRebar.majorStirrup
                            ? ` · 端箍筋 ${activeMidasRebar.majorStirrup.number}-${activeMidasRebar.majorStirrup.rebarName}@${activeMidasRebar.majorStirrup.spacingCm}cm`
                            : ''}
                          {activeMidasRebar.majorStirrupMid
                            ? ` · 中央箍筋 ${activeMidasRebar.majorStirrupMid.number}-${activeMidasRebar.majorStirrupMid.rebarName}@${activeMidasRebar.majorStirrupMid.spacingCm}cm`
                            : ''}
                        </div>
                      )}
                    </div>
                  )}

                  {/* CAD Layer Toggles + RC05 / Classic View Switch */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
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

                    <div className="flex items-center gap-1.5">
                      {inlineDrawingMode === 'rc05' && (
                        <>
                          <select
                            aria-label="選擇出圖比例"
                            value={drawingScale}
                            onChange={(e) => setDrawingScale(Number(e.target.value) as Rc05DrawingScale)}
                            className="bg-[#090d16] border border-slate-800 rounded px-2 py-0.5 text-[11px] font-mono text-amber-300 focus:outline-none focus:border-amber-500"
                          >
                            {RC05_DRAWING_SCALES.map((sc) => (
                              <option key={sc} value={sc}>
                                比例 1:{sc}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="選擇圖框尺寸"
                            value={sheetSize}
                            onChange={(e) => setSheetSize(e.target.value as Rc05SheetSize)}
                            className="bg-[#090d16] border border-slate-800 rounded px-2 py-0.5 text-[11px] font-mono text-cyan-300 focus:outline-none focus:border-cyan-500"
                          >
                            {(Object.keys(RC05_SHEET_FRAMES) as Rc05SheetSize[]).map((sz) => (
                              <option key={sz} value={sz}>
                                圖框 {RC05_SHEET_FRAMES[sz].label}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      {inlineDrawingMode === 'rc05' && activeDesign.kind === 'beam' && (
                        <>
                          <div className="flex items-center rounded bg-[#090d16] p-0.5 border border-slate-800">
                            <button
                              type="button"
                              onClick={() => setBeamViewMode('elevation')}
                              className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                                beamViewMode === 'elevation'
                                  ? 'bg-emerald-500/20 text-emerald-300 font-medium'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              梁縱斷面圖
                            </button>
                            <button
                              type="button"
                              onClick={() => setBeamViewMode('sections')}
                              className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                                beamViewMode === 'sections'
                                  ? 'bg-emerald-500/20 text-emerald-300 font-medium'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              梁橫斷面圖集 ({sectionSheets.length}張)
                            </button>
                          </div>
                          <div className="flex items-center rounded bg-[#090d16] p-0.5 border border-slate-800">
                            <button
                              type="button"
                              onClick={() => setInlineBeamStyle('girder')}
                              className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                                inlineBeamStyle === 'girder'
                                  ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              大梁
                            </button>
                            <button
                              type="button"
                              onClick={() => setInlineBeamStyle('secondary')}
                              className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                                inlineBeamStyle === 'secondary'
                                  ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              小梁
                            </button>
                          </div>
                        </>
                      )}
                      <div className="flex items-center rounded bg-[#090d16] p-0.5 border border-slate-800">
                        <button
                          type="button"
                          onClick={() => setInlineDrawingMode('rc05')}
                          className={`px-2.5 py-0.5 rounded text-[11px] transition-colors ${
                            inlineDrawingMode === 'rc05'
                              ? 'bg-sky-500/20 text-sky-300 font-medium'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          出圖預覽
                        </button>
                        <button
                          type="button"
                          onClick={() => setInlineDrawingMode('classic')}
                          className={`px-2.5 py-0.5 rounded text-[11px] transition-colors ${
                            inlineDrawingMode === 'classic'
                              ? 'bg-sky-500/20 text-sky-300 font-medium'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          簡化斷面檢視
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Consolidated Beam Cross-Sections Pagination Bar */}
                  {inlineDrawingMode === 'rc05' && activeDesign.kind === 'beam' && beamViewMode === 'sections' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#090d16] border border-emerald-500/30 px-3 py-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2 text-slate-300 font-mono">
                        <span className="text-emerald-300 font-semibold">
                          梁橫斷面圖集 · {sectionScopeLabel}
                        </span>
                        <span className="text-slate-500">|</span>
                        <span>
                          共 {allBeamDesigns.length} 支梁 · 依梁編號及梁端／中間斷面分類
                        </span>
                        {activeSectionPage && (
                          <span className="text-cyan-300">
                            · 本張：{activeSectionPage.beamRangeLabel} ({activeSectionPage.rows.length} 支)
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSectionSheetIndex((i) => Math.max(0, i - 1))}
                          disabled={safeSectionSheetIndex <= 0}
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-[#111827] border border-slate-700 text-slate-200 hover:border-emerald-400 disabled:opacity-35 transition-colors"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>上一張</span>
                        </button>

                        {sectionSheets.length <= 6 ? (
                          <div className="flex items-center gap-1">
                            {sectionSheets.map((pg) => (
                              <button
                                key={pg.pageIndex}
                                type="button"
                                onClick={() => setSectionSheetIndex(pg.pageIndex)}
                                title={`第 ${pg.pageIndex + 1} 張：${pg.beamRangeLabel}`}
                                className={`px-2 py-0.5 rounded font-mono transition-colors border ${
                                  pg.pageIndex === safeSectionSheetIndex
                                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-semibold'
                                    : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                                }`}
                              >
                                第 {pg.pageIndex + 1} 張
                              </button>
                            ))}
                          </div>
                        ) : (
                          <select
                            aria-label="切換梁橫斷面圖張次"
                            value={safeSectionSheetIndex}
                            onChange={(e) => setSectionSheetIndex(Number(e.target.value))}
                            className="bg-[#111827] border border-slate-700 rounded px-2 py-0.5 font-mono text-emerald-300 focus:outline-none focus:border-emerald-400"
                          >
                            {sectionSheets.map((pg) => (
                              <option key={pg.pageIndex} value={pg.pageIndex}>
                                第 {pg.pageIndex + 1} / {pg.totalPages} 張 ({pg.beamRangeLabel})
                              </option>
                            ))}
                          </select>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setSectionSheetIndex((i) => Math.min(sectionSheets.length - 1, i + 1))
                          }
                          disabled={safeSectionSheetIndex >= sectionSheets.length - 1}
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-[#111827] border border-slate-700 text-slate-200 hover:border-emerald-400 disabled:opacity-35 transition-colors"
                        >
                          <span>下一張</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Interactive CAD Vector Drawings */}
                  {inlineDrawingMode === 'rc05' ? (
                    <div className="space-y-3">
                      <div
                        onClick={() => setIsPreviewOpen(true)}
                        title="點擊開啟全螢幕配筋圖預覽視窗 (支援縮放、平移、圖層與列印)"
                        className="group relative rounded-md bg-[#080b10] border border-slate-800/90 hover:border-cyan-500/60 overflow-hidden cursor-pointer transition-colors"
                      >
                        <div className="w-full aspect-[1400/960]">
                          <Rc05RebarSheetSvg
                            design={activeDesign}
                            continuousSpans={continuousBeamSpans}
                            continuousJointSupports={continuousJointSupports}
                            continuousJointLabels={continuousJointLabels}
                            continuousJointWidthsCm={continuousJointWidthsCm}
                            stackedElevationRows={stackedElevationRows}
                            allBeamDesigns={allBeamDesigns}
                            storyOrder={storyOrder}
                            sectionSheetIndex={safeSectionSheetIndex}
                            sectionScopeLabel={sectionScopeLabel}
                            params={params}
                            modelName={model.metadata.name}
                            beamStyle={inlineBeamStyle}
                            beamViewMode={beamViewMode}
                            sheetSize={sheetSize}
                            drawingScale={drawingScale}
                            entityOverrides={
                              (cadEditsByFrame[activeSheetCadKey] ?? EMPTY_CAD_SHEET_EDITS)
                                .entityOverrides
                            }
                            readonlyMarkups={
                              cadEditsByFrame[activeSheetCadKey] ?? EMPTY_CAD_SHEET_EDITS
                            }
                            layers={{
                              ...DEFAULT_RC05_LAYERS,
                              conc: layers.conc,
                              rebar: layers.main,
                              stirrup: layers.stirrup,
                              dim: layers.dim,
                              text: layers.text,
                              symbol: layers.dim || layers.text,
                              border: true,
                            }}
                          />
                        </div>
                        <div className="absolute top-3 right-3 opacity-85 group-hover:opacity-100 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0b101b]/90 border border-cyan-500/50 text-[11px] text-cyan-200 shadow-lg">
                          <Maximize2 className="w-3 h-3" />
                          <span>點擊開啟配筋圖預覽視窗</span>
                        </div>
                      </div>
                      {activeDesign.kind === 'column' && (
                        <ColumnCadSheet design={activeDesign} params={params} layers={layers} />
                      )}
                    </div>
                  ) : activeDesign.kind === 'beam' ? (
                    <div className="space-y-4">
                      <BeamElevationCadSvg
                        design={activeDesign}
                        continuousSpans={continuousBeamSpans}
                        continuousJointSupports={continuousJointSupports}
                        continuousJointLabels={continuousJointLabels}
                        continuousJointWidthsCm={continuousJointWidthsCm}
                        stackedElevationRows={stackedElevationRows}
                        storyOrder={storyOrder}
                        params={params}
                        layers={layers}
                      />
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <BeamSectionSvg
                          b={activeDesign.b}
                          h={activeDesign.h}
                          cover={params.cover}
                          stirrupDb={activeDesign.stirrupBar.db}
                          zone={activeDesign.zones.left}
                          stirrupNote={`${activeDesign.stirrupBar.size}@${activeDesign.stirrupSpacingEndCm}cm`}
                          layers={layers}
                        />
                        <BeamSectionSvg
                          b={activeDesign.b}
                          h={activeDesign.h}
                          cover={params.cover}
                          stirrupDb={activeDesign.stirrupBar.db}
                          zone={activeDesign.zones.mid}
                          stirrupNote={`${activeDesign.stirrupBar.size}@${activeDesign.stirrupSpacingMidCm}cm`}
                          layers={layers}
                        />
                        <BeamSectionSvg
                          b={activeDesign.b}
                          h={activeDesign.h}
                          cover={params.cover}
                          stirrupDb={activeDesign.stirrupBar.db}
                          zone={activeDesign.zones.right}
                          stirrupNote={`${activeDesign.stirrupBar.size}@${activeDesign.stirrupSpacingEndCm}cm`}
                          layers={layers}
                        />
                      </div>
                    </div>
                  ) : (
                    <ColumnCadSheet design={activeDesign} params={params} layers={layers} />
                  )}
                </div>

                {/* Taiwan Concrete Code Verification Calculation Table */}
                <div className="rounded-lg bg-[#111827] border border-slate-800/90 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">
                      《建築物混凝土結構設計規範》條文檢核計算摘要
                    </h2>
                    <span className="text-xs font-mono text-slate-400">
                      f&apos;c={params.fc} · fy={params.fy} kgf/cm² · {params.seismicClass}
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

      {/* Full-Screen Interactive RC05 Rebar Preview Modal */}
      {activeDesign && (
        <RebarPreviewModal
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          design={activeDesign}
          continuousSpans={continuousBeamSpans}
          continuousJointSupports={continuousJointSupports}
          continuousJointLabels={continuousJointLabels}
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
          beamViewMode={beamViewMode}
          onChangeBeamViewMode={setBeamViewMode}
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
      )}
    </div>
  );
};
