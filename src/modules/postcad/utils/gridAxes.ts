import { NodeDef, StructuralModel } from '../types/structural';

export interface GridAxisDef {
  id: string; // e.g. 'X1'..'X6', 'Y1'..'Y6'
  direction: 'X' | 'Y'; // 'X' => vertical / primarily Y-running line (X1..Xn); 'Y' => horizontal or sloped X-running line (Y1..Ym)
  coord: number; // orthogonal x (for X-axis) or y (for Y-axis); for skewed line, signed perpendicular offset (m)
  isSkewed?: boolean;
  angleDeg?: number; // angle relative to +X (for Y-axis) or +Y (for X-axis), 0 for orthogonal
  originX: number; // reference point on axis line (m)
  originY: number;
  dirX: number; // unit direction vector along the axis line
  dirY: number;
  sMin: number; // minimum parametric coordinate along (dirX, dirY) covered by frames
  sMax: number; // maximum parametric coordinate along (dirX, dirY) covered by frames
  label: string; // e.g. '柱線 X1 立面圖' or '柱線 Y5 立面圖 (斜軸 10.2°)'
  frameIds: string[];
}

export const GRID_TOL_M = 0.35;

export type AxisLineGeom = Pick<GridAxisDef, 'originX' | 'originY' | 'dirX' | 'dirY'>;

/** Perpendicular distance (m) from 2D point (x, y) to an axis line */
export function pointDistToAxis(x: number, y: number, ax: AxisLineGeom): number {
  const nx = -ax.dirY;
  const ny = ax.dirX;
  return Math.abs((x - ax.originX) * nx + (y - ax.originY) * ny);
}

/** Parametric coordinate s (m) of 2D point (x, y) projected along axis direction (dirX, dirY) */
export function projectPointOnAxis(x: number, y: number, ax: AxisLineGeom): number {
  return (x - ax.originX) * ax.dirX + (y - ax.originY) * ax.dirY;
}

/** Intersect two 2D axis lines; returns parametric coordinates { s1, s2, x, y } or null if parallel */
export function intersectGridAxes(
  ax1: AxisLineGeom,
  ax2: AxisLineGeom
): { s1: number; s2: number; x: number; y: number } | null {
  const det = ax1.dirX * ax2.dirY - ax1.dirY * ax2.dirX;
  if (Math.abs(det) < 1e-4) return null;
  const dx = ax2.originX - ax1.originX;
  const dy = ax2.originY - ax1.originY;
  const s1 = (dx * ax2.dirY - dy * ax2.dirX) / det;
  const s2 = (dx * ax1.dirY - dy * ax1.dirX) / det;
  return {
    s1,
    s2,
    x: ax1.originX + s1 * ax1.dirX,
    y: ax1.originY + s1 * ax1.dirY,
  };
}

/** Cluster 1D coordinates within tolerance and return sorted representative coordinates */
function clusterCoords(values: number[], tol = GRID_TOL_M): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const v of sorted) {
    const last = clusters[clusters.length - 1];
    if (!last || Math.abs(v - last[last.length - 1]) > tol) {
      clusters.push([v]);
    } else {
      last.push(v);
    }
  }
  return clusters.map((c) => Number((c.reduce((a, b) => a + b, 0) / c.length).toFixed(3)));
}

export function findNearestOrthogonalAxis(
  coord: number,
  axes: GridAxisDef[],
  tol = 0.45
): GridAxisDef | null {
  let best: GridAxisDef | null = null;
  let bestDist = Infinity;
  for (const ax of axes) {
    if (ax.isSkewed) continue;
    const d = Math.abs(ax.coord - coord);
    if (d <= tol && d < bestDist) {
      bestDist = d;
      best = ax;
    }
  }
  return best;
}

export function findNearestAxisForPoint(
  x: number,
  y: number,
  axes: GridAxisDef[],
  tol = 0.45
): GridAxisDef | null {
  let best: GridAxisDef | null = null;
  let bestScore = Infinity;
  for (const ax of axes) {
    const d = pointDistToAxis(x, y, ax);
    if (d > tol) continue;
    const s = projectPointOnAxis(x, y, ax);
    if (ax.isSkewed && (s < ax.sMin - 0.6 || s > ax.sMax + 0.6)) continue;
    // Slight preference for orthogonal axes when equidistant (e.g. junction of Y1 & Y5 at (0,0))
    const score = d + (ax.isSkewed ? 0.02 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = ax;
    }
  }
  return best;
}

const gridAxesCache = new WeakMap<
  StructuralModel,
  { nodeCount: number; frameCount: number; result: { xAxes: GridAxisDef[]; yAxes: GridAxisDef[] } }
>();

/**
 * Extract primary orthogonal + sloped (skewed) X1..Xn and Y1..Ym column/girder grid axes:
 * - X-axes (X1..Xn): vertical column lines (constant X, dir = (0, 1)) + any skewed Y-running lines
 * - Y-axes (Y1..Ym): horizontal column lines (constant Y, dir = (1, 0)) + any skewed X-running lines
 *   (e.g. RC_4F.mgn: X1..X6 vertical, Y1..Y4 horizontal, Y5 & Y6 sloped 10.2° front girder axes)
 */
export function extractModelGridAxes(model: StructuralModel): {
  xAxes: GridAxisDef[];
  yAxes: GridAxisDef[];
} {
  const cached = gridAxesCache.get(model);
  if (
    cached &&
    cached.nodeCount === model.nodes.length &&
    cached.frameCount === model.frames.length
  ) {
    return cached.result;
  }

  const nodeMap = new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n]));
  const colFrames = model.frames.filter((f) => f.type === 'column');
  const beamFrames = model.frames.filter((f) => f.type === 'beam');

  // Collect ALL unique column endpoint plan positions (including both ends of slanted columns!)
  const colPlanPts: Array<{ x: number; y: number }> = [];
  const addColPt = (x: number, y: number) => {
    if (!colPlanPts.some((p) => Math.hypot(p.x - x, p.y - y) <= GRID_TOL_M)) {
      colPlanPts.push({ x, y });
    }
  };
  for (const cf of colFrames) {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    if (nI) addColPt(nI.x, nI.y);
    if (nJ) addColPt(nJ.x, nJ.y);
  }
  const sourcePts =
    colPlanPts.length > 0
      ? colPlanPts
      : model.nodes.map((n) => ({ x: n.x, y: n.y }));

  const rawXCoords = clusterCoords(sourcePts.map((p) => p.x));
  const rawYCoords = clusterCoords(sourcePts.map((p) => p.y));

  // Filter orthogonal grid lines: require >= 2 distinct column plan points OR >= 1 collinear beam
  const filterPrimaryConstX = (coords: number[]) => {
    const kept = coords.filter((coord) => {
      const colCount = colPlanPts.filter((p) => Math.abs(p.x - coord) <= GRID_TOL_M).length;
      const beamCount = beamFrames.filter((f) => {
        const nI = nodeMap.get(f.nodeI);
        const nJ = nodeMap.get(f.nodeJ);
        return (
          nI &&
          nJ &&
          Math.abs(nI.x - coord) <= GRID_TOL_M &&
          Math.abs(nJ.x - coord) <= GRID_TOL_M
        );
      }).length;
      return colCount >= 2 || beamCount >= 1;
    });
    return kept.length > 0 ? kept : coords;
  };

  const filterPrimaryConstY = (coords: number[]) => {
    const kept = coords.filter((coord) => {
      const colCount = colPlanPts.filter((p) => Math.abs(p.y - coord) <= GRID_TOL_M).length;
      const beamCount = beamFrames.filter((f) => {
        const nI = nodeMap.get(f.nodeI);
        const nJ = nodeMap.get(f.nodeJ);
        return (
          nI &&
          nJ &&
          Math.abs(nI.y - coord) <= GRID_TOL_M &&
          Math.abs(nJ.y - coord) <= GRID_TOL_M
        );
      }).length;
      return colCount >= 2 || beamCount >= 1;
    });
    return kept.length > 0 ? kept : coords;
  };

  const primaryXCoords = filterPrimaryConstX(rawXCoords);
  const primaryYCoords = filterPrimaryConstY(rawYCoords);

  // Detect skewed (non-orthogonal) girder/column lines from angled beams connecting >= 2 column positions
  interface SkewCluster {
    dirX: number;
    dirY: number;
    offset: number; // signed perpendicular offset (-dirY*x + dirX*y)
    pts: Array<{ x: number; y: number }>;
  }
  const skewClusters: SkewCluster[] = [];
  for (const bf of beamFrames) {
    const nI = nodeMap.get(bf.nodeI);
    const nJ = nodeMap.get(bf.nodeJ);
    if (!nI || !nJ) continue;
    const dx = nJ.x - nI.x;
    const dy = nJ.y - nI.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.2) continue;
    let ux = dx / len;
    let uy = dy / len;
    // Skip orthogonal beams
    if (Math.abs(ux) < 0.08 || Math.abs(uy) < 0.08) continue;
    // Canonicalize direction: if primarily X-running (|ux| >= |uy|), ensure ux > 0; else uy > 0
    if (Math.abs(ux) >= Math.abs(uy)) {
      if (ux < 0) {
        ux = -ux;
        uy = -uy;
      }
    } else if (uy < 0) {
      ux = -ux;
      uy = -uy;
    }
    const midX = (nI.x + nJ.x) / 2;
    const midY = (nI.y + nJ.y) / 2;
    const offset = -uy * midX + ux * midY;

    const match = skewClusters.find(
      (cl) =>
        Math.abs(cl.dirX * ux + cl.dirY * uy) > 0.995 &&
        Math.abs(cl.offset - offset) <= GRID_TOL_M
    );
    if (match) {
      match.pts.push({ x: nI.x, y: nI.y }, { x: nJ.x, y: nJ.y });
    } else {
      skewClusters.push({
        dirX: ux,
        dirY: uy,
        offset,
        pts: [
          { x: nI.x, y: nI.y },
          { x: nJ.x, y: nJ.y },
        ],
      });
    }
  }

  // Refine skewed lines & keep only real column/girder axes (>= 2 distinct column positions along line)
  const validSkewX: Array<{
    originX: number;
    originY: number;
    dirX: number;
    dirY: number;
    offset: number;
    angleDeg: number;
    sMin: number;
    sMax: number;
  }> = [];
  const validSkewY: typeof validSkewX = [];

  for (const cl of skewClusters) {
    const p0 = cl.pts[0];
    let minS = Infinity;
    let maxS = -Infinity;
    let startPt = p0;
    let endPt = p0;
    for (const pt of cl.pts) {
      const s = (pt.x - p0.x) * cl.dirX + (pt.y - p0.y) * cl.dirY;
      if (s < minS) {
        minS = s;
        startPt = pt;
      }
      if (s > maxS) {
        maxS = s;
        endPt = pt;
      }
    }
    const spanLen = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    if (spanLen < 1.0) continue;
    const dirX = (endPt.x - startPt.x) / spanLen;
    const dirY = (endPt.y - startPt.y) / spanLen;
    const lineGeom: AxisLineGeom = { originX: startPt.x, originY: startPt.y, dirX, dirY };

    const colsOnLine = colPlanPts.filter((p) => {
      if (pointDistToAxis(p.x, p.y, lineGeom) > GRID_TOL_M) return false;
      const s = projectPointOnAxis(p.x, p.y, lineGeom);
      return s >= -0.6 && s <= spanLen + 0.6;
    });
    if (colsOnLine.length < 2) continue;

    const offset = Number((-dirY * startPt.x + dirX * startPt.y).toFixed(3));
    const entry = {
      originX: Number(startPt.x.toFixed(3)),
      originY: Number(startPt.y.toFixed(3)),
      dirX,
      dirY,
      offset,
      angleDeg: Number(((Math.atan2(dirY, dirX) * 180) / Math.PI).toFixed(1)),
      sMin: 0,
      sMax: Number(spanLen.toFixed(3)),
    };
    if (Math.abs(dirX) >= Math.abs(dirY)) {
      validSkewY.push(entry);
    } else {
      validSkewX.push(entry);
    }
  }
  validSkewY.sort((a, b) => a.offset - b.offset);
  validSkewX.sort((a, b) => a.offset - b.offset);

  const collectAxisFrames = (
    axGeom: AxisLineGeom,
    isSkewed: boolean,
    skewSpan?: { sMin: number; sMax: number }
  ): { frameIds: string[]; sMin: number; sMax: number } => {
    const frameIds: string[] = [];
    let sMin = Infinity;
    let sMax = -Infinity;

    for (const f of model.frames) {
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (!nI || !nJ) continue;
      const dI = pointDistToAxis(nI.x, nI.y, axGeom);
      const dJ = pointDistToAxis(nJ.x, nJ.y, axGeom);
      const sI = projectPointOnAxis(nI.x, nI.y, axGeom);
      const sJ = projectPointOnAxis(nJ.x, nJ.y, axGeom);

      let onAxis = false;
      if (f.type === 'beam') {
        onAxis = dI <= GRID_TOL_M && dJ <= GRID_TOL_M;
      } else if (f.type === 'column') {
        const horizLean = Math.hypot(nJ.x - nI.x, nJ.y - nI.y);
        if (dI <= GRID_TOL_M && dJ <= GRID_TOL_M) {
          onAxis = true;
        } else if (
          horizLean > 0.05 &&
          (dI <= GRID_TOL_M || dJ <= GRID_TOL_M) &&
          Math.abs(sI - sJ) <= GRID_TOL_M
        ) {
          onAxis = true;
        }
      } else {
        onAxis = dI <= GRID_TOL_M && dJ <= GRID_TOL_M;
      }

      if (onAxis && isSkewed && skewSpan) {
        const inSpan =
          Math.min(sI, sJ) >= skewSpan.sMin - 0.6 &&
          Math.max(sI, sJ) <= skewSpan.sMax + 0.6;
        if (!inSpan) onAxis = false;
      }

      if (onAxis) {
        frameIds.push(f.id);
        sMin = Math.min(sMin, sI, sJ);
        sMax = Math.max(sMax, sI, sJ);
      }
    }

    if (!Number.isFinite(sMin) || !Number.isFinite(sMax)) {
      sMin = skewSpan?.sMin ?? 0;
      sMax = skewSpan?.sMax ?? 10;
    }
    return { frameIds, sMin: Number(sMin.toFixed(3)), sMax: Number(sMax.toFixed(3)) };
  };

  // Optional ETABS explicit grid line labels (e.g. X1..X5, Y1-, Y1..Y3 from Grid Definitions - Grid Lines)
  const etabsXGrids = [...(model.etabsGridLines ?? [])]
    .filter((g) => g.direction === 'X')
    .sort((a, b) => a.coord - b.coord);
  const etabsYGrids = [...(model.etabsGridLines ?? [])]
    .filter((g) => g.direction === 'Y')
    .sort((a, b) => a.coord - b.coord);

  const buildUniqueFallbackId = (prefix: 'X' | 'Y', used: Set<string>, startNum: number): string => {
    let n = startNum;
    while (used.has(`${prefix}${n}`)) n++;
    const id = `${prefix}${n}`;
    used.add(id);
    return id;
  };

  // Build X-axes: if ETABS Grid Lines are defined, anchor directly to real ETABS X grid lines carrying frames
  // (plus any extra multi-column line not in ETABS grid), avoiding duplicate IDs or secondary-beam-only lines.
  const xAxes: GridAxisDef[] = [];
  if (etabsXGrids.length > 0) {
    const usedIds = new Set<string>();
    for (const gl of etabsXGrids) {
      const geom: AxisLineGeom = { originX: gl.coord, originY: 0, dirX: 0, dirY: 1 };
      const { frameIds, sMin, sMax } = collectAxisFrames(geom, false);
      if (frameIds.length === 0) continue;
      usedIds.add(gl.id);
      xAxes.push({
        id: gl.id,
        direction: 'X',
        coord: gl.coord,
        isSkewed: false,
        angleDeg: 0,
        ...geom,
        sMin,
        sMax,
        label: `柱線 ${gl.id} 立面圖`,
        frameIds,
      });
    }
    // Append any extra real column line (>= 2 columns) not covered by ETABS grid definitions
    for (const coord of primaryXCoords) {
      if (xAxes.some((ax) => Math.abs(ax.coord - coord) <= GRID_TOL_M)) continue;
      const colCount = colPlanPts.filter((p) => Math.abs(p.x - coord) <= GRID_TOL_M).length;
      if (colCount < 2) continue;
      const id = buildUniqueFallbackId('X', usedIds, xAxes.length + 1);
      const geom: AxisLineGeom = { originX: coord, originY: 0, dirX: 0, dirY: 1 };
      const { frameIds, sMin, sMax } = collectAxisFrames(geom, false);
      xAxes.push({
        id,
        direction: 'X',
        coord,
        isSkewed: false,
        angleDeg: 0,
        ...geom,
        sMin,
        sMax,
        label: `柱線 ${id} 立面圖`,
        frameIds,
      });
    }
    xAxes.sort((a, b) => a.coord - b.coord);
  } else {
    primaryXCoords.forEach((coord, idx) => {
      const id = `X${idx + 1}`;
      const geom: AxisLineGeom = { originX: coord, originY: 0, dirX: 0, dirY: 1 };
      const { frameIds, sMin, sMax } = collectAxisFrames(geom, false);
      xAxes.push({
        id,
        direction: 'X',
        coord,
        isSkewed: false,
        angleDeg: 0,
        ...geom,
        sMin,
        sMax,
        label: `柱線 ${id} 立面圖`,
        frameIds,
      });
    });
  }
  validSkewX.forEach((sk) => {
    const usedX = new Set(xAxes.map((a) => a.id));
    const id = buildUniqueFallbackId('X', usedX, xAxes.length + 1);
    const geom: AxisLineGeom = {
      originX: sk.originX,
      originY: sk.originY,
      dirX: sk.dirX,
      dirY: sk.dirY,
    };
    const { frameIds, sMin, sMax } = collectAxisFrames(geom, true, {
      sMin: sk.sMin,
      sMax: sk.sMax,
    });
    xAxes.push({
      id,
      direction: 'X',
      coord: sk.offset,
      isSkewed: true,
      angleDeg: sk.angleDeg,
      ...geom,
      sMin,
      sMax,
      label: `柱線 ${id} 立面圖 (斜軸 ${sk.angleDeg.toFixed(1)}°)`,
      frameIds,
    });
  });

  // Build Y-axes: if ETABS Grid Lines are defined, anchor directly to real ETABS Y grid lines carrying frames
  const yAxes: GridAxisDef[] = [];
  if (etabsYGrids.length > 0) {
    const usedIds = new Set<string>();
    for (const gl of etabsYGrids) {
      const geom: AxisLineGeom = { originX: 0, originY: gl.coord, dirX: 1, dirY: 0 };
      const { frameIds, sMin, sMax } = collectAxisFrames(geom, false);
      if (frameIds.length === 0) continue;
      usedIds.add(gl.id);
      yAxes.push({
        id: gl.id,
        direction: 'Y',
        coord: gl.coord,
        isSkewed: false,
        angleDeg: 0,
        ...geom,
        sMin,
        sMax,
        label: `柱線 ${gl.id} 立面圖`,
        frameIds,
      });
    }
    for (const coord of primaryYCoords) {
      if (yAxes.some((ax) => Math.abs(ax.coord - coord) <= GRID_TOL_M)) continue;
      const colCount = colPlanPts.filter((p) => Math.abs(p.y - coord) <= GRID_TOL_M).length;
      if (colCount < 2) continue;
      const id = buildUniqueFallbackId('Y', usedIds, yAxes.length + 1);
      const geom: AxisLineGeom = { originX: 0, originY: coord, dirX: 1, dirY: 0 };
      const { frameIds, sMin, sMax } = collectAxisFrames(geom, false);
      yAxes.push({
        id,
        direction: 'Y',
        coord,
        isSkewed: false,
        angleDeg: 0,
        ...geom,
        sMin,
        sMax,
        label: `柱線 ${id} 立面圖`,
        frameIds,
      });
    }
    yAxes.sort((a, b) => a.coord - b.coord);
  } else {
    primaryYCoords.forEach((coord, idx) => {
      const id = `Y${idx + 1}`;
      const geom: AxisLineGeom = { originX: 0, originY: coord, dirX: 1, dirY: 0 };
      const { frameIds, sMin, sMax } = collectAxisFrames(geom, false);
      yAxes.push({
        id,
        direction: 'Y',
        coord,
        isSkewed: false,
        angleDeg: 0,
        ...geom,
        sMin,
        sMax,
        label: `柱線 ${id} 立面圖`,
        frameIds,
      });
    });
  }
  validSkewY.forEach((sk) => {
    const usedY = new Set(yAxes.map((a) => a.id));
    const id = buildUniqueFallbackId('Y', usedY, yAxes.length + 1);
    const geom: AxisLineGeom = {
      originX: sk.originX,
      originY: sk.originY,
      dirX: sk.dirX,
      dirY: sk.dirY,
    };
    const { frameIds, sMin, sMax } = collectAxisFrames(geom, true, {
      sMin: sk.sMin,
      sMax: sk.sMax,
    });
    yAxes.push({
      id,
      direction: 'Y',
      coord: sk.offset,
      isSkewed: true,
      angleDeg: sk.angleDeg,
      ...geom,
      sMin,
      sMax,
      label: `柱線 ${id} 立面圖 (斜軸 ${sk.angleDeg.toFixed(1)}°)`,
      frameIds,
    });
  });

  const result = { xAxes, yAxes };
  gridAxesCache.set(model, {
    nodeCount: model.nodes.length,
    frameCount: model.frames.length,
    result,
  });
  return result;
}

/**
 * Resolve the crossing structural grid-axis ID (e.g. 'X1', 'X2', 'Y1', 'Y1/Y5')
 * for every column joint along a beam chain:
 * - Beams running primarily along X (Y-grid beams, including sloped Y5/Y6) label columns with X-axes (X1..Xn).
 * - Beams running primarily along Y (X-grid beams) label columns with Y-axes (Y1..Ym).
 */
export function resolveBeamJointAxisLabels(
  model: StructuralModel,
  jointCoords: Array<{ x: number; y: number; z: number } | null>,
  jointSupports: boolean[],
  ux: number,
  uy: number
): Array<string | null> {
  const { xAxes, yAxes } = extractModelGridAxes(model);
  const runsAlongX = Math.abs(ux) >= Math.abs(uy);
  const primaryAxes = runsAlongX ? xAxes : yAxes;
  const fallbackAxes = runsAlongX ? yAxes : xAxes;

  const matchAxes = (x: number, y: number, axes: GridAxisDef[], tol: number): string | null => {
    const hits: Array<{ ax: GridAxisDef; dist: number }> = [];
    for (const ax of axes) {
      // Skip axes collinear with the beam itself
      if (Math.abs(ax.dirX * ux + ax.dirY * uy) > 0.92) continue;
      const d = pointDistToAxis(x, y, ax);
      if (d > tol) continue;
      const s = projectPointOnAxis(x, y, ax);
      if (ax.isSkewed && (s < ax.sMin - 0.65 || s > ax.sMax + 0.65)) continue;
      hits.push({ ax, dist: d });
    }
    if (hits.length === 0) return null;

    hits.sort((a, b) => {
      if (Math.abs(a.dist - b.dist) > 0.08) return a.dist - b.dist;
      const aSkew = a.ax.isSkewed ? 1 : 0;
      const bSkew = b.ax.isSkewed ? 1 : 0;
      if (aSkew !== bSkew) return aSkew - bSkew;
      return a.ax.id.localeCompare(b.ax.id, undefined, { numeric: true });
    });

    const first = hits[0];
    const ids = [first.ax.id];
    // Combine coincident non-parallel crossing axes (e.g. orthogonal Y1 + sloped Y5 meeting at X3)
    for (let k = 1; k < hits.length; k++) {
      const h = hits[k];
      if (h.dist > first.dist + 0.15) continue;
      const parallelToFirst =
        Math.abs(first.ax.dirX * h.ax.dirX + first.ax.dirY * h.ax.dirY) > 0.995;
      if (!parallelToFirst && !ids.includes(h.ax.id)) {
        ids.push(h.ax.id);
      }
    }
    return ids.join('/');
  };

  return jointCoords.map((pt, idx) => {
    if (!jointSupports[idx] || !pt) return null;
    return (
      matchAxes(pt.x, pt.y, primaryAxes, 0.45) ??
      matchAxes(pt.x, pt.y, primaryAxes, 0.65) ??
      matchAxes(pt.x, pt.y, fallbackAxes, 0.45)
    );
  });
}
