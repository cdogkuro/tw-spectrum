import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Grid, Layers, Maximize2, LayoutGrid } from 'lucide-react';
import type { SteelBasePlateInput, SteelBasePlateResult } from '../types/steel';
import {
  CONTOUR_FIELD_META,
  MIDAS_CONTOUR_COLORS,
  computeMidasLegendScale,
  formatMidasCalloutValue,
  formatMidasTick,
  getContourFieldArrayAndPeak,
  getMidasBandColor,
  type FemContourDataMode,
  type FemContourFieldId,
  type FemContourUnitMode,
} from '../utils/midasContourScale';
import { KN_PER_TF } from '../engine/steelDesignEngine';

interface BasePlateFemContourPanelProps {
  input: SteelBasePlateInput;
  result: SteelBasePlateResult;
  isDark: boolean;
}

interface HoverInspectState {
  ex: number;
  ey: number;
  xMm: number;
  yMm: number;
  clamped: boolean;
  mxx: number;
  myy: number;
  vxx: number;
  vyy: number;
  mxy: number;
  q: number;
  w: number;
}

interface SingleContourCanvasProps {
  fieldId: FemContourFieldId;
  input: SteelBasePlateInput;
  result: SteelBasePlateResult;
  dataMode: FemContourDataMode;
  unitMode: FemContourUnitMode;
  showMesh: boolean;
  showColumn: boolean;
  showPeakMarker: boolean;
  isDark: boolean;
  compact: boolean;
  onExpand?: () => void;
}

const FOUR_UP_FIELDS: FemContourFieldId[] = ['mxx', 'myy', 'vxx', 'vyy'];
const ALL_SINGLE_FIELDS: FemContourFieldId[] = ['mxx', 'myy', 'vxx', 'vyy', 'mxy', 'q', 'w'];

/** Locate grid element index containing coordinate v */
function locateGridCell(coords: number[], v: number): number {
  const n = coords.length - 1;
  if (n <= 0) return 0;
  if (v <= coords[0]) return 0;
  if (v >= coords[n]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (v >= coords[mid + 1]) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** Exact convex quadrilateral containment test (CCW or CW vertices) */
function pointInConvexQuad(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number
): boolean {
  const c0 = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
  const c1 = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
  const c2 = (x3 - x2) * (py - y2) - (y3 - y2) * (px - x2);
  const c3 = (x0 - x3) * (py - y3) - (y0 - y3) * (px - x3);
  const eps = 1e-5;
  const allPos = c0 >= -eps && c1 >= -eps && c2 >= -eps && c3 >= -eps;
  const allNeg = c0 <= eps && c1 <= eps && c2 <= eps && c3 <= eps;
  return allPos || allNeg;
}

const SingleContourMap: React.FC<SingleContourCanvasProps> = ({
  fieldId,
  input,
  result,
  dataMode,
  unitMode,
  showMesh,
  showColumn,
  showPeakMarker,
  isDark,
  compact,
  onExpand,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInspectState | null>(null);

  const contour = result.femContour;
  const meta = CONTOUR_FIELD_META[fieldId];
  const scaleFactor = meta.scaleFactor(unitMode);
  const unitLabel = meta.unitLabel(unitMode);

  const { data, peak } = useMemo(
    () => getContourFieldArrayAndPeak(contour, fieldId, dataMode),
    [contour, fieldId, dataMode]
  );

  const legendScale = useMemo(
    () =>
      computeMidasLegendScale(
        data,
        contour.clampedElem,
        meta.skipClamped,
        scaleFactor,
        meta.isShearOrSignedSpike
      ),
    [data, contour.clampedElem, meta.skipClamped, scaleFactor, meta.isShearOrSignedSpike]
  );

  // Logical coordinate system for the SVG + Canvas viewport
  const svgW = compact ? 420 : 620;
  const plateAreaTop = 10;
  const plateMaxW = compact ? 356 : 510;
  const plateMaxH = compact ? 290 : 410;
  const N = Math.max(input.plateNMm, 100);
  const B = Math.max(input.plateBMm, 100);
  const pxPerMm = Math.min(plateMaxW / N, plateMaxH / B);
  const drawW = N * pxPerMm;
  const drawH = B * pxPerMm;
  const plateX = (svgW - drawW) / 2;
  const plateY = plateAreaTop + (plateMaxH - drawH) / 2;

  const legendTop = plateAreaTop + plateMaxH + 22;
  const legendBarH = compact ? 13 : 16;
  const legendBarW = compact ? 360 : 528;
  const legendX = (svgW - legendBarW) / 2;
  const svgH = legendTop + legendBarH + 24;

  const toSvgX = useCallback((xMm: number) => plateX + (xMm + N / 2) * pxPerMm, [plateX, N, pxPerMm]);
  const toSvgY = useCallback((yMm: number) => plateY + (B / 2 - yMm) * pxPerMm, [plateY, B, pxPerMm]);

  // High-DPI Canvas rendering of general deformed Q4 polygons + crisp curved white mesh polylines
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cw = Math.max(1, Math.round(drawW * dpr));
    const ch = Math.max(1, Math.round(drawH * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, drawW, drawH);

    const { nx, ny, nodeX, nodeY, clampedElem } = contour;
    const ny1 = ny + 1;
    const halfN = N / 2;
    const halfB = B / 2;
    const clampedFill = isDark ? '#1e293b' : '#e2e8f0';

    // 1. Fill all Q4 elements using true nodal coordinates (supports smoothed anchor-conforming mesh)
    for (let ex = 0; ex < nx; ex++) {
      const col0 = ex * ny1;
      const col1 = (ex + 1) * ny1;
      for (let ey = 0; ey < ny; ey++) {
        const n0 = col0 + ey;
        const n1 = col1 + ey;
        const n2 = col1 + ey + 1;
        const n3 = col0 + ey + 1;

        const x0 = (nodeX[n0] + halfN) * pxPerMm;
        const y0 = (halfB - nodeY[n0]) * pxPerMm;
        const x1 = (nodeX[n1] + halfN) * pxPerMm;
        const y1 = (halfB - nodeY[n1]) * pxPerMm;
        const x2 = (nodeX[n2] + halfN) * pxPerMm;
        const y2 = (halfB - nodeY[n2]) * pxPerMm;
        const x3 = (nodeX[n3] + halfN) * pxPerMm;
        const y3 = (halfB - nodeY[n3]) * pxPerMm;

        const eIdx = ex * ny + ey;
        const fillCol =
          meta.skipClamped && clampedElem[eIdx]
            ? clampedFill
            : getMidasBandColor(data[eIdx] * scaleFactor, legendScale);

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x3, y3);
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();
        if (!showMesh) {
          // Eliminate sub-pixel anti-aliasing seams between adjacent quads when mesh lines are hidden
          ctx.strokeStyle = fillCol;
          ctx.lineWidth = 0.55;
          ctx.stroke();
        }
      }
    }

    // 2. Crisp curved white FEM element mesh polylines (signature midas Design+ look)
    if (showMesh) {
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.86)' : 'rgba(255,255,255,0.80)';
      ctx.lineWidth = nx > 40 ? 0.52 : 0.72;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let ix = 0; ix <= nx; ix++) {
        const col = ix * ny1;
        for (let iy = 0; iy <= ny; iy++) {
          const ni = col + iy;
          const x = (nodeX[ni] + halfN) * pxPerMm;
          const y = (halfB - nodeY[ni]) * pxPerMm;
          if (iy === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      for (let iy = 0; iy <= ny; iy++) {
        for (let ix = 0; ix <= nx; ix++) {
          const ni = ix * ny1 + iy;
          const x = (nodeX[ni] + halfN) * pxPerMm;
          const y = (halfB - nodeY[ni]) * pxPerMm;
          if (ix === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    ctx.restore();
  }, [contour, data, drawW, drawH, N, B, pxPerMm, scaleFactor, legendScale, meta.skipClamped, showMesh, isDark]);

  // Column outline geometry in SVG coordinates
  const colOutlineEl = useMemo(() => {
    if (!showColumn) return null;
    const sec = result.colSection;
    const isRotY = result.columnOrientation === 'Y';
    const dX = isRotY ? sec.bfMm : sec.dMm;
    const bY = isRotY ? sec.dMm : sec.bfMm;
    const tfDraw = Math.max(sec.tfMm * pxPerMm, 2.5);
    const twDraw = Math.max(sec.twMm * pxPerMm, 2.2);
    const wPx = dX * pxPerMm;
    const hPx = bY * pxPerMm;
    const cx = toSvgX(0);
    const cy = toSvgY(0);
    const x0 = cx - wPx / 2;
    const y0 = cy - hPx / 2;
    const strokeCol = '#0f172a';

    if (sec.category === 'BOX') {
      const iw = Math.max(wPx - 2 * twDraw, 2);
      const ih = Math.max(hPx - 2 * tfDraw, 2);
      return (
        <g pointerEvents="none">
          <rect x={x0} y={y0} width={wPx} height={hPx} fill="none" stroke={strokeCol} strokeWidth={1.5} strokeDasharray="4 2" />
          <rect x={x0 + twDraw} y={y0 + tfDraw} width={iw} height={ih} fill="none" stroke={strokeCol} strokeWidth={1} strokeOpacity={0.75} strokeDasharray="3 2" />
        </g>
      );
    }
    if (sec.category === 'PIPE') {
      const ro = (dX / 2) * pxPerMm;
      const ri = Math.max(ro - twDraw, 2);
      return (
        <g pointerEvents="none">
          <circle cx={cx} cy={cy} r={ro} fill="none" stroke={strokeCol} strokeWidth={1.5} strokeDasharray="4 2" />
          <circle cx={cx} cy={cy} r={ri} fill="none" stroke={strokeCol} strokeWidth={1} strokeOpacity={0.75} strokeDasharray="3 2" />
        </g>
      );
    }
    // H-Section (RH / BH)
    if (isRotY) {
      // Flanges top/bottom along X, web vertical at x = 0
      const d = [
        `M ${x0} ${y0}`,
        `H ${x0 + wPx}`,
        `V ${y0 + tfDraw}`,
        `H ${cx + twDraw / 2}`,
        `V ${y0 + hPx - tfDraw}`,
        `H ${x0 + wPx}`,
        `V ${y0 + hPx}`,
        `H ${x0}`,
        `V ${y0 + hPx - tfDraw}`,
        `H ${cx - twDraw / 2}`,
        `V ${y0 + tfDraw}`,
        `H ${x0}`,
        'Z',
      ].join(' ');
      return (
        <path
          d={d}
          fill="none"
          stroke={strokeCol}
          strokeWidth={1.4}
          strokeDasharray="4 2"
          strokeOpacity={0.85}
          pointerEvents="none"
        />
      );
    }
    // Standard orientation: flanges left/right at x = ±d/2, web horizontal at y = 0
    const d = [
      `M ${x0} ${y0}`,
      `H ${x0 + tfDraw}`,
      `V ${cy - twDraw / 2}`,
      `H ${x0 + wPx - tfDraw}`,
      `V ${y0}`,
      `H ${x0 + wPx}`,
      `V ${y0 + hPx}`,
      `H ${x0 + wPx - tfDraw}`,
      `V ${cy + twDraw / 2}`,
      `H ${x0 + tfDraw}`,
      `V ${y0 + hPx}`,
      `H ${x0}`,
      'Z',
    ].join(' ');
    return (
      <path
        d={d}
        fill="none"
        stroke={strokeCol}
        strokeWidth={1.4}
        strokeDasharray="4 2"
        strokeOpacity={0.85}
        pointerEvents="none"
      />
    );
  }, [showColumn, result.colSection, result.columnOrientation, pxPerMm, toSvgX, toSvgY]);

  // Peak marker & white callout box position (clamped inside viewBox)
  const peakScaled = peak.val * scaleFactor;
  const peakText = formatMidasCalloutValue(peakScaled, unitLabel);
  const peakSvgX = toSvgX(peak.xMm);
  const peakSvgY = toSvgY(peak.yMm);
  const calloutW = Math.max(peakText.length * 6.2 + 12, 74);
  const calloutH = 18;
  const placeLeft = peakSvgX + 10 + calloutW > plateX + drawW - 2;
  const placeBelow = peakSvgY - calloutH - 6 < plateY + 2;
  const calloutX = placeLeft ? Math.max(plateX + 2, peakSvgX - 8 - calloutW) : peakSvgX + 8;
  const calloutY = placeBelow ? Math.min(plateY + drawH - calloutH - 2, peakSvgY + 6) : peakSvgY - calloutH - 4;

  // Interactive mouse hover inspection (supports general deformed Q4 quads)
  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sx = ((e.clientX - rect.left) / rect.width) * svgW;
      const sy = ((e.clientY - rect.top) / rect.height) * svgH;
      if (sx < plateX || sx > plateX + drawW || sy < plateY || sy > plateY + drawH) {
        setHoverInfo(null);
        return;
      }
      const xMm = (sx - plateX) / pxPerMm - N / 2;
      const yMm = B / 2 - (sy - plateY) / pxPerMm;
      const exGuess = locateGridCell(contour.xs, xMm);
      const eyGuess = locateGridCell(contour.ys, yMm);

      const { nx, ny, nodeX, nodeY } = contour;
      const ny1 = ny + 1;
      let ex = exGuess;
      let ey = eyGuess;
      let found = false;
      let bestDist2 = Infinity;

      const xMin = Math.max(0, exGuess - 2);
      const xMax = Math.min(nx - 1, exGuess + 2);
      const yMin = Math.max(0, eyGuess - 2);
      const yMax = Math.min(ny - 1, eyGuess + 2);

      for (let ix = xMin; ix <= xMax && !found; ix++) {
        const col0 = ix * ny1;
        const col1 = (ix + 1) * ny1;
        for (let iy = yMin; iy <= yMax; iy++) {
          const n0 = col0 + iy;
          const n1 = col1 + iy;
          const n2 = col1 + iy + 1;
          const n3 = col0 + iy + 1;
          const qx0 = nodeX[n0], qy0 = nodeY[n0];
          const qx1 = nodeX[n1], qy1 = nodeY[n1];
          const qx2 = nodeX[n2], qy2 = nodeY[n2];
          const qx3 = nodeX[n3], qy3 = nodeY[n3];
          if (pointInConvexQuad(xMm, yMm, qx0, qy0, qx1, qy1, qx2, qy2, qx3, qy3)) {
            ex = ix;
            ey = iy;
            found = true;
            break;
          }
          const cx = 0.25 * (qx0 + qx1 + qx2 + qx3);
          const cy = 0.25 * (qy0 + qy1 + qy2 + qy3);
          const d2 = (xMm - cx) * (xMm - cx) + (yMm - cy) * (yMm - cy);
          if (d2 < bestDist2) {
            bestDist2 = d2;
            ex = ix;
            ey = iy;
          }
        }
      }

      const n0 = ex * ny1 + ey;
      const n1 = (ex + 1) * ny1 + ey;
      const n2 = (ex + 1) * ny1 + (ey + 1);
      const n3 = ex * ny1 + (ey + 1);
      const cxMm = 0.25 * (nodeX[n0] + nodeX[n1] + nodeX[n2] + nodeX[n3]);
      const cyMm = 0.25 * (nodeY[n0] + nodeY[n1] + nodeY[n2] + nodeY[n3]);

      const eIdx = ex * ny + ey;
      const isRaw = dataMode === 'raw';
      const fScale = unitMode === 'kN' ? 1 : 1 / KN_PER_TF;
      const qScale = unitMode === 'kN' ? 1 : 10.197162;

      setHoverInfo({
        ex,
        ey,
        xMm: cxMm,
        yMm: cyMm,
        clamped: contour.clampedElem[eIdx] === 1,
        mxx: (isRaw ? contour.mxxRaw[eIdx] : contour.mxxNodalAvg[eIdx]) * fScale,
        myy: (isRaw ? contour.myyRaw[eIdx] : contour.myyNodalAvg[eIdx]) * fScale,
        vxx: (isRaw ? contour.vxxRaw[eIdx] : contour.vxxNodalAvg[eIdx]) * fScale,
        vyy: (isRaw ? contour.vyyRaw[eIdx] : contour.vyyNodalAvg[eIdx]) * fScale,
        mxy: (isRaw ? contour.mxyRaw[eIdx] : contour.mxyNodalAvg[eIdx]) * fScale,
        q: contour.qMpa[eIdx] * qScale,
        w: contour.wMm[eIdx],
      });
    },
    [svgW, svgH, plateX, plateY, drawW, drawH, pxPerMm, N, B, contour, dataMode, unitMode]
  );

  const anchorRadiusPx = Math.max(Math.min((input.anchorDiaMm / 2) * pxPerMm * 1.15, compact ? 5.2 : 7), compact ? 3.5 : 4.5);
  const segW = legendBarW / 12;

  return (
    <div className="flex flex-col rounded-[5px] border border-slate-200 bg-white dark:border-[#1e293b] dark:bg-[#0c1118]">
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5 dark:border-[#1c2636]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-900 dark:text-[#f1f5f9]">
            <span>{meta.midasHeader}</span>
            <span className="font-normal text-slate-400 dark:text-[#64748b]">·</span>
            <span className="truncate text-[10.5px] font-normal text-slate-500 dark:text-[#8494a7]">
              {fieldId === 'q' && result.femSupportMode === 'winkler'
                ? 'Winkler 僅受壓彈簧基礎承壓應力'
                : dataMode === 'raw'
                  ? meta.rawSubtitle
                  : meta.nodalSubtitle}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-[10.5px] font-semibold text-blue-700 dark:text-[#38bdf8]">
            極值 {peakText}
          </span>
          {compact && onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="inline-flex h-5.5 w-5.5 items-center justify-center rounded-[3px] border border-slate-200 text-slate-500 hover:border-blue-400 hover:text-blue-600 dark:border-[#243247] dark:text-[#8494a7] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
              title={`放大檢視 ${meta.shortName}`}
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Hybrid Canvas + SVG Contour Viewport */}
      <div className="relative px-2 py-2">
        <div
          className="relative mx-auto w-full select-none"
          style={{ aspectRatio: `${svgW} / ${svgH}`, maxWidth: compact ? 460 : 680 }}
        >
          {/* Positioned HiDPI Canvas exactly aligned with SVG plate rectangle */}
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute"
            style={{
              left: `${(plateX / svgW) * 100}%`,
              top: `${(plateY / svgH) * 100}%`,
              width: `${(drawW / svgW) * 100}%`,
              height: `${(drawH / svgH) * 100}%`,
            }}
          />

          {/* Crisp Vector SVG Overlay: border, column outline, pink anchors, blue X peak, staggered 12-band legend */}
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="relative block h-full w-full cursor-crosshair"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverInfo(null)}
          >
            {/* Plate outer crisp frame */}
            <rect
              x={plateX}
              y={plateY}
              width={drawW}
              height={drawH}
              fill="none"
              stroke={isDark ? '#94a3b8' : '#94a3b8'}
              strokeWidth={1.0}
            />

            {/* Column section outline */}
            {colOutlineEl}

            {/* X/Y Coordinate Triad aligned with 2D Plan View (+X right, +Y up) */}
            {(() => {
              const ox = Math.max(8, plateX - 24);
              const oy = plateY + drawH - 2;
              const axisLen = compact ? 15 : 20;
              const axisCol = isDark ? '#cbd5e1' : '#334155';
              return (
                <g pointerEvents="none">
                  <line x1={ox} y1={oy} x2={ox + axisLen} y2={oy} stroke={axisCol} strokeWidth={1.1} />
                  <polygon points={`${ox + axisLen + 3},${oy} ${ox + axisLen - 1.5},${oy - 2.2} ${ox + axisLen - 1.5},${oy + 2.2}`} fill={axisCol} />
                  <text x={ox + axisLen + 4} y={oy + 3} fontSize={compact ? 7.8 : 8.8} fontWeight={700} fill={axisCol} fontFamily="JetBrains Mono, Consolas, monospace">X</text>
                  <line x1={ox} y1={oy} x2={ox} y2={oy - axisLen} stroke={axisCol} strokeWidth={1.1} />
                  <polygon points={`${ox},${oy - axisLen - 3} ${ox - 2.2},${oy - axisLen + 1.5} ${ox + 2.2},${oy - axisLen + 1.5}`} fill={axisCol} />
                  <text x={ox - 2.6} y={oy - axisLen - 5.5} fontSize={compact ? 7.8 : 8.8} fontWeight={700} fill={axisCol} fontFamily="JetBrains Mono, Consolas, monospace">Y</text>
                </g>
              );
            })()}

            {/* Anchor bolt circles (midas signature soft pink with subtle outline) */}
            {result.anchors.map((a) => {
              const ax = toSvgX(a.xMm);
              const ay = toSvgY(a.yMm);
              return (
                <circle
                  key={a.id}
                  cx={ax}
                  cy={ay}
                  r={anchorRadiusPx}
                  fill="#f9c6d9"
                  stroke="#9d174d"
                  strokeOpacity={0.45}
                  strokeWidth={0.7}
                  pointerEvents="none"
                />
              );
            })}

            {/* Blue × peak marker + crisp white bordered callout (midas Design+ style) */}
            {showPeakMarker && Number.isFinite(peakScaled) && (
              <g pointerEvents="none">
                <line
                  x1={peakSvgX - 5.5}
                  y1={peakSvgY - 5.5}
                  x2={peakSvgX + 5.5}
                  y2={peakSvgY + 5.5}
                  stroke="#0022ff"
                  strokeWidth={1.7}
                />
                <line
                  x1={peakSvgX - 5.5}
                  y1={peakSvgY + 5.5}
                  x2={peakSvgX + 5.5}
                  y2={peakSvgY - 5.5}
                  stroke="#0022ff"
                  strokeWidth={1.7}
                />
                <rect
                  x={calloutX}
                  y={calloutY}
                  width={calloutW}
                  height={calloutH}
                  rx={1.5}
                  fill="#ffffff"
                  fillOpacity={0.96}
                  stroke="#64748b"
                  strokeWidth={0.75}
                />
                <text
                  x={calloutX + calloutW / 2}
                  y={calloutY + 12.2}
                  textAnchor="middle"
                  fontSize={compact ? 9.5 : 10.5}
                  fontWeight={700}
                  fill="#0f172a"
                  fontFamily="JetBrains Mono, Consolas, monospace"
                >
                  {peakText}
                </text>
              </g>
            )}

            {/* Hover element highlight (deformed Q4 polygon) */}
            {hoverInfo && (() => {
              const ny1 = contour.ny + 1;
              const n0 = hoverInfo.ex * ny1 + hoverInfo.ey;
              const n1 = (hoverInfo.ex + 1) * ny1 + hoverInfo.ey;
              const n2 = (hoverInfo.ex + 1) * ny1 + (hoverInfo.ey + 1);
              const n3 = hoverInfo.ex * ny1 + (hoverInfo.ey + 1);
              const pts = [
                `${toSvgX(contour.nodeX[n0]).toFixed(1)},${toSvgY(contour.nodeY[n0]).toFixed(1)}`,
                `${toSvgX(contour.nodeX[n1]).toFixed(1)},${toSvgY(contour.nodeY[n1]).toFixed(1)}`,
                `${toSvgX(contour.nodeX[n2]).toFixed(1)},${toSvgY(contour.nodeY[n2]).toFixed(1)}`,
                `${toSvgX(contour.nodeX[n3]).toFixed(1)},${toSvgY(contour.nodeY[n3]).toFixed(1)}`,
              ].join(' ');
              return (
                <g pointerEvents="none">
                  <polygon
                    points={pts}
                    fill="rgba(255,255,255,0.28)"
                    stroke="#0f172a"
                    strokeWidth={1.2}
                  />
                </g>
              );
            })()}

            {/* 12-band discrete midas rainbow legend bar */}
            <g pointerEvents="none">
              {MIDAS_CONTOUR_COLORS.map((hex, i) => (
                <rect
                  key={hex}
                  x={legendX + i * segW}
                  y={legendTop}
                  width={segW + 0.25}
                  height={legendBarH}
                  fill={hex}
                />
              ))}
              <rect
                x={legendX}
                y={legendTop}
                width={legendBarW}
                height={legendBarH}
                fill="none"
                stroke={isDark ? '#94a3b8' : '#94a3b8'}
                strokeWidth={0.75}
              />

              {/* Staggered 13 boundary tick labels (even below, odd above — exact midas layout) */}
              {legendScale.ticks.map((tVal, j) => {
                const tx = legendX + j * segW;
                const isUpper = j % 2 === 1;
                const ty = isUpper ? legendTop - 4 : legendTop + legendBarH + 11;
                const anchor = j === 0 ? 'start' : j === 12 ? 'end' : 'middle';
                return (
                  <text
                    key={j}
                    x={tx}
                    y={ty}
                    textAnchor={anchor}
                    fontSize={compact ? 8.4 : 9.5}
                    fontWeight={j === 0 || j === 12 ? 700 : 600}
                    fill={isDark ? '#f1f5f9' : '#1e293b'}
                    fontFamily="JetBrains Mono, Consolas, monospace"
                  >
                    {formatMidasTick(tVal)}
                  </text>
                );
              })}
            </g>
          </svg>
        </div>

        {/* Live Element Probe Strip */}
        <div className="mt-1 flex min-h-[22px] flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-slate-100 pt-1.5 font-mono text-[10px] text-slate-600 dark:border-[#1c2636] dark:text-[#cbd5e1]">
          {hoverInfo ? (
            <>
              <span className="font-semibold text-slate-800 dark:text-[#f8fafc]">
                ({hoverInfo.xMm.toFixed(0)}, {hoverInfo.yMm.toFixed(0)}) mm
                {hoverInfo.clamped ? ' · 柱斷面剛域' : ''}
              </span>
              <span>
                Mxx={hoverInfo.mxx.toFixed(2)} · Myy={hoverInfo.myy.toFixed(2)} {unitMode === 'kN' ? 'kN·m/m' : 't·m/m'} · Vxx=
                {hoverInfo.vxx.toFixed(1)} · Vyy={hoverInfo.vyy.toFixed(1)} {unitMode === 'kN' ? 'kN/m' : 't/m'}
              </span>
            </>
          ) : (
            <>
              <span>
                範圍：{formatMidasTick(legendScale.trueMin)} ～ {formatMidasTick(legendScale.trueMax)} {unitLabel}
              </span>
              <span className="text-slate-500 dark:text-[#94a3b8]">移至網格檢視單元內力</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const BasePlateFemContourPanel: React.FC<BasePlateFemContourPanelProps> = ({
  input,
  result,
  isDark,
}) => {
  const [layoutMode, setLayoutMode] = useState<'grid4' | 'single'>('grid4');
  const [activeField, setActiveField] = useState<FemContourFieldId>('mxx');
  const [dataMode, setDataMode] = useState<FemContourDataMode>('raw');
  const [unitMode, setUnitMode] = useState<FemContourUnitMode>('kN');
  const [showMesh, setShowMesh] = useState(true);
  const [showColumn, setShowColumn] = useState(true);
  const [showPeakMarker, setShowPeakMarker] = useState(true);

  const handleExpandField = useCallback((f: FemContourFieldId) => {
    setActiveField(f);
    setLayoutMode('single');
  }, []);

  const mxxDesignDisplay =
    unitMode === 'kN'
      ? `${result.femMxxKNmPerM.toFixed(2)} kN·m/m`
      : `${(result.femMxxKNmPerM / KN_PER_TF).toFixed(2)} tonf·m/m`;
  const myyDesignDisplay =
    unitMode === 'kN'
      ? `${result.femMyyKNmPerM.toFixed(2)} kN·m/m`
      : `${(result.femMyyKNmPerM / KN_PER_TF).toFixed(2)} tonf·m/m`;
  const vxxDesignDisplay =
    unitMode === 'kN'
      ? `${result.femVxxKNPerM.toFixed(1)} kN/m`
      : `${(result.femVxxKNPerM / KN_PER_TF).toFixed(1)} tonf/m`;
  const vyyDesignDisplay =
    unitMode === 'kN'
      ? `${result.femVyyKNPerM.toFixed(1)} kN/m`
      : `${(result.femVyyKNPerM / KN_PER_TF).toFixed(1)} tonf/m`;

  return (
    <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#0f141c]">
      {/* Panel Title & Controls */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2.5 border-b border-slate-100 pb-2.5 dark:border-[#1c2636]">
        <div>
          <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
            2D Plate FEM 底板內力雲圖（彎矩圖 Mxx / Myy · 剪力圖 Vxx / Vyy）
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
            等參 Q4 {result.femMeshLabel}（{result.femMeshType === 'smoothed_anchor' ? '錨栓貼合平滑' : '正交'} ·{' '}
            {result.femSupportMode === 'winkler'
              ? `Winkler ks=${(result.femWinklerKsNPerMm3 * 101.97162).toFixed(0)} kgf/cm³`
              : '剛性線性接觸'}
            ）· 座標 +X右 / +Y上（同平面剖面）· 設計檢核：Mxx={mxxDesignDisplay} · Myy={myyDesignDisplay} · Vxx={vxxDesignDisplay} · Vyy={vyyDesignDisplay}
          </div>
        </div>

        {/* Control Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          {/* 4-Up vs Single View */}
          <div className="inline-flex rounded-[4px] border border-slate-300 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
            <button
              type="button"
              onClick={() => setLayoutMode('grid4')}
              className={`inline-flex h-5.5 items-center gap-1 rounded-[3px] px-2 font-medium transition-colors ${
                layoutMode === 'grid4'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              四圖總覽
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('single')}
              className={`inline-flex h-5.5 items-center gap-1 rounded-[3px] px-2 font-medium transition-colors ${
                layoutMode === 'single'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              單圖檢視
            </button>
          </div>

          {/* Element Raw (midas) vs Nodal Average */}
          <div className="inline-flex rounded-[4px] border border-slate-300 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
            <button
              type="button"
              onClick={() => setDataMode('raw')}
              className={`h-5.5 rounded-[3px] px-2 font-medium transition-colors ${
                dataMode === 'raw'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
              title="同 midas Design+：直接顯示各有限元素未依節點平均之單元內力"
            >
              單元內力（同 midas）
            </button>
            <button
              type="button"
              onClick={() => setDataMode('nodal')}
              className={`h-5.5 rounded-[3px] px-2 font-medium transition-colors ${
                dataMode === 'nodal'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
              title="標準有限元素相鄰單元節點平均結果（板厚設計檢核依據）"
            >
              節點平均
            </button>
          </div>

          {/* Unit Toggle (kN for midas direct comparison vs tonf metric) */}
          <div className="inline-flex rounded-[4px] border border-slate-300 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
            <button
              type="button"
              onClick={() => setUnitMode('kN')}
              className={`h-5.5 rounded-[3px] px-2 font-mono font-medium transition-colors ${
                unitMode === 'kN'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
            >
              kN·m/m
            </button>
            <button
              type="button"
              onClick={() => setUnitMode('tonf')}
              className={`h-5.5 rounded-[3px] px-2 font-mono font-medium transition-colors ${
                unitMode === 'tonf'
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
            >
              tonf·m/m
            </button>
          </div>

          {/* Overlay toggles */}
          <button
            type="button"
            onClick={() => setShowMesh((v) => !v)}
            className={`inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 font-medium transition-colors ${
              showMesh
                ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-[#38bdf8]/60 dark:bg-[#132236] dark:text-[#38bdf8]'
                : 'border-slate-200 bg-white text-slate-500 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7]'
            }`}
          >
            <Grid className="h-3 w-3" />
            網格
          </button>
          <button
            type="button"
            onClick={() => setShowColumn((v) => !v)}
            className={`inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 font-medium transition-colors ${
              showColumn
                ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-[#38bdf8]/60 dark:bg-[#132236] dark:text-[#38bdf8]'
                : 'border-slate-200 bg-white text-slate-500 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7]'
            }`}
          >
            <Layers className="h-3 w-3" />
            柱輪廓
          </button>
          <button
            type="button"
            onClick={() => setShowPeakMarker((v) => !v)}
            className={`inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 font-medium transition-colors ${
              showPeakMarker
                ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-[#38bdf8]/60 dark:bg-[#132236] dark:text-[#38bdf8]'
                : 'border-slate-200 bg-white text-slate-500 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7]'
            }`}
          >
            × 極值
          </button>
        </div>
      </div>

      {/* Single-map field selector bar */}
      {layoutMode === 'single' && (
        <div className="mb-2.5 flex flex-wrap items-center gap-1">
          {ALL_SINGLE_FIELDS.map((fid) => {
            const active = activeField === fid;
            return (
              <button
                key={fid}
                type="button"
                onClick={() => setActiveField(fid)}
                className={`h-6 rounded-[4px] border px-2.5 font-mono text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white dark:border-[#38bdf8] dark:bg-[#38bdf8] dark:text-slate-950'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1]'
                }`}
              >
                {CONTOUR_FIELD_META[fid].shortName}
              </button>
            );
          })}
        </div>
      )}

      {/* Contour Plots Grid or Enlarged Single Plot */}
      {layoutMode === 'grid4' ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {FOUR_UP_FIELDS.map((fid) => (
            <SingleContourMap
              key={fid}
              fieldId={fid}
              input={input}
              result={result}
              dataMode={dataMode}
              unitMode={unitMode}
              showMesh={showMesh}
              showColumn={showColumn}
              showPeakMarker={showPeakMarker}
              isDark={isDark}
              compact
              onExpand={() => handleExpandField(fid)}
            />
          ))}
        </div>
      ) : (
        <SingleContourMap
          fieldId={activeField}
          input={input}
          result={result}
          dataMode={dataMode}
          unitMode={unitMode}
          showMesh={showMesh}
          showColumn={showColumn}
          showPeakMarker={showPeakMarker}
          isDark={isDark}
          compact={false}
        />
      )}
    </div>
  );
};
