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
/** Strict elevation cut-plane tolerance (m) for explicit ETABS grid lines */
const EXPLICIT_GRID_TOL_M = 0.06;
/** Column/beam elevation plane tolerance (m) for auto-clustered axes without explicit ETABS grid definitions */
const AUTO_GRID_TOL_M = 0.12;
/** Clustering tolerance (m) when inferring orthogonal grid coordinates without explicit ETABS grid lines */
const AUTO_CLUSTER_TOL_M = 0.16;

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
function clusterCoords(values: number[], tol = AUTO_CLUSTER_TOL_M): number[] {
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
  // Use cluster median so a single eccentric outlier cannot pull an axis away from aligned columns
  return clusters.map((c) => Number(c[Math.floor(c.length / 2)].toFixed(3)));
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
 *
 * Uses two-pass nearest-parallel-axis exclusive ownership with strict cut-plane tolerance for
 * explicit ETABS grid lines so neighboring parallel axes or off-grid columns never bleed into
 * unrelated elevation views.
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

  // Collect unique column endpoint plan positions (prefer vertical column positions for orthogonal clustering
  // so slanted columns don't shift orthogonal grid coordinates)
  const colPlanPts: Array<{ x: number; y: number }> = [];
  const verticalColPts: Array<{ x: number; y: number }> = [];
  const addUniquePt = (list: Array<{ x: number; y: number }>, x: number, y: number, tol: number) => {
    if (!list.some((p) => Math.hypot(p.x - x, p.y - y) <= tol)) {
      list.push({ x, y });
    }
  };
  for (const cf of colFrames) {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    if (!nI || !nJ) continue;
    const horizLean = Math.hypot(nJ.x - nI.x, nJ.y - nI.y);
    addUniquePt(colPlanPts, nI.x, nI.y, AUTO_CLUSTER_TOL_M);
    addUniquePt(colPlanPts, nJ.x, nJ.y, AUTO_CLUSTER_TOL_M);
    if (horizLean <= 0.05) {
      addUniquePt(verticalColPts, (nI.x + nJ.x) / 2, (nI.y + nJ.y) / 2, AUTO_CLUSTER_TOL_M);
    }
  }
  const sourcePts =
    verticalColPts.length > 0
      ? verticalColPts
      : colPlanPts.length > 0
        ? colPlanPts
        : model.nodes.map((n) => ({ x: n.x, y: n.y }));

  const rawXCoords = clusterCoords(sourcePts.map((p) => p.x), AUTO_CLUSTER_TOL_M);
  const rawYCoords = clusterCoords(sourcePts.map((p) => p.y), AUTO_CLUSTER_TOL_M);

  // Filter orthogonal grid lines: require >= 2 distinct column plan points OR >= 1 collinear beam
  const filterPrimaryConstX = (coords: number[]) => {
    const kept = coords.filter((coord) => {
      const colCount = colPlanPts.filter((p) => Math.abs(p.x - coord) <= AUTO_CLUSTER_TOL_M).length;
      const beamCount = beamFrames.filter((f) => {
        const nI = nodeMap.get(f.nodeI);
        const nJ = nodeMap.get(f.nodeJ);
        return (
          nI &&
          nJ &&
          Math.abs(nI.x - coord) <= AUTO_CLUSTER_TOL_M &&
          Math.abs(nJ.x - coord) <= AUTO_CLUSTER_TOL_M
        );
      }).length;
      return colCount >= 2 || beamCount >= 1;
    });
    return kept.length > 0 ? kept : coords;
  };

  const filterPrimaryConstY = (coords: number[]) => {
    const kept = coords.filter((coord) => {
      const colCount = colPlanPts.filter((p) => Math.abs(p.y - coord) <= AUTO_CLUSTER_TOL_M).length;
      const beamCount = beamFrames.filter((f) => {
        const nI = nodeMap.get(f.nodeI);
        const nJ = nodeMap.get(f.nodeJ);
        return (
          nI &&
          nJ &&
          Math.abs(nI.y - coord) <= AUTO_CLUSTER_TOL_M &&
          Math.abs(nJ.y - coord) <= AUTO_CLUSTER_TOL_M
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
        Math.abs(cl.offset - offset) <= AUTO_CLUSTER_TOL_M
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

  interface AxisCandidate {
    id: string;
    direction: 'X' | 'Y';
    coord: number;
    isSkewed: boolean;
    angleDeg: number;
    originX: number;
    originY: number;
    dirX: number;
    dirY: number;
    label: string;
    isExplicit: boolean;
    tol: number;
    skewSpan?: { sMin: number; sMax: number };
    frameIds: string[];
    beamNodeIds: Set<string>;
    sMin: number;
    sMax: number;
  }

  const makeCandidate = (
    base: Omit<AxisCandidate, 'frameIds' | 'beamNodeIds' | 'sMin' | 'sMax'>
  ): AxisCandidate => ({
    ...base,
    frameIds: [],
    beamNodeIds: new Set<string>(),
    sMin: Infinity,
    sMax: -Infinity,
  });

  // Pass 1: Build candidate X-axes and Y-axes geometries before assigning frames
  const xCandidates: AxisCandidate[] = [];
  if (etabsXGrids.length > 0) {
    const usedIds = new Set<string>();
    for (const gl of etabsXGrids) {
      usedIds.add(gl.id);
      xCandidates.push(
        makeCandidate({
          id: gl.id,
          direction: 'X',
          coord: gl.coord,
          isSkewed: false,
          angleDeg: 0,
          originX: gl.coord,
          originY: 0,
          dirX: 0,
          dirY: 1,
          label: `柱線 ${gl.id} 立面圖`,
          isExplicit: true,
          tol: EXPLICIT_GRID_TOL_M,
        })
      );
    }
    // Append any extra real column line (>= 2 columns) far from all explicit ETABS X grid lines
    for (const coord of primaryXCoords) {
      if (xCandidates.some((ax) => Math.abs(ax.coord - coord) <= GRID_TOL_M)) continue;
      const colCount = colPlanPts.filter((p) => Math.abs(p.x - coord) <= AUTO_CLUSTER_TOL_M).length;
      if (colCount < 2) continue;
      const id = buildUniqueFallbackId('X', usedIds, xCandidates.length + 1);
      xCandidates.push(
        makeCandidate({
          id,
          direction: 'X',
          coord,
          isSkewed: false,
          angleDeg: 0,
          originX: coord,
          originY: 0,
          dirX: 0,
          dirY: 1,
          label: `柱線 ${id} 立面圖`,
          isExplicit: false,
          tol: AUTO_GRID_TOL_M,
        })
      );
    }
    xCandidates.sort((a, b) => a.coord - b.coord);
  } else {
    primaryXCoords.forEach((coord, idx) => {
      const id = `X${idx + 1}`;
      xCandidates.push(
        makeCandidate({
          id,
          direction: 'X',
          coord,
          isSkewed: false,
          angleDeg: 0,
          originX: coord,
          originY: 0,
          dirX: 0,
          dirY: 1,
          label: `柱線 ${id} 立面圖`,
          isExplicit: false,
          tol: AUTO_GRID_TOL_M,
        })
      );
    });
  }
  validSkewX.forEach((sk) => {
    const usedX = new Set(xCandidates.map((a) => a.id));
    const id = buildUniqueFallbackId('X', usedX, xCandidates.length + 1);
    xCandidates.push(
      makeCandidate({
        id,
        direction: 'X',
        coord: sk.offset,
        isSkewed: true,
        angleDeg: sk.angleDeg,
        originX: sk.originX,
        originY: sk.originY,
        dirX: sk.dirX,
        dirY: sk.dirY,
        label: `柱線 ${id} 立面圖 (斜軸 ${sk.angleDeg.toFixed(1)}°)`,
        isExplicit: false,
        tol: AUTO_GRID_TOL_M,
        skewSpan: { sMin: sk.sMin, sMax: sk.sMax },
      })
    );
  });

  const yCandidates: AxisCandidate[] = [];
  if (etabsYGrids.length > 0) {
    const usedIds = new Set<string>();
    for (const gl of etabsYGrids) {
      usedIds.add(gl.id);
      yCandidates.push(
        makeCandidate({
          id: gl.id,
          direction: 'Y',
          coord: gl.coord,
          isSkewed: false,
          angleDeg: 0,
          originX: 0,
          originY: gl.coord,
          dirX: 1,
          dirY: 0,
          label: `柱線 ${gl.id} 立面圖`,
          isExplicit: true,
          tol: EXPLICIT_GRID_TOL_M,
        })
      );
    }
    for (const coord of primaryYCoords) {
      if (yCandidates.some((ax) => Math.abs(ax.coord - coord) <= GRID_TOL_M)) continue;
      const colCount = colPlanPts.filter((p) => Math.abs(p.y - coord) <= AUTO_CLUSTER_TOL_M).length;
      if (colCount < 2) continue;
      const id = buildUniqueFallbackId('Y', usedIds, yCandidates.length + 1);
      yCandidates.push(
        makeCandidate({
          id,
          direction: 'Y',
          coord,
          isSkewed: false,
          angleDeg: 0,
          originX: 0,
          originY: coord,
          dirX: 1,
          dirY: 0,
          label: `柱線 ${id} 立面圖`,
          isExplicit: false,
          tol: AUTO_GRID_TOL_M,
        })
      );
    }
    yCandidates.sort((a, b) => a.coord - b.coord);
  } else {
    primaryYCoords.forEach((coord, idx) => {
      const id = `Y${idx + 1}`;
      yCandidates.push(
        makeCandidate({
          id,
          direction: 'Y',
          coord,
          isSkewed: false,
          angleDeg: 0,
          originX: 0,
          originY: coord,
          dirX: 1,
          dirY: 0,
          label: `柱線 ${id} 立面圖`,
          isExplicit: false,
          tol: AUTO_GRID_TOL_M,
        })
      );
    });
  }
  validSkewY.forEach((sk) => {
    const usedY = new Set(yCandidates.map((a) => a.id));
    const id = buildUniqueFallbackId('Y', usedY, yCandidates.length + 1);
    yCandidates.push(
      makeCandidate({
        id,
        direction: 'Y',
        coord: sk.offset,
        isSkewed: true,
        angleDeg: sk.angleDeg,
        originX: sk.originX,
        originY: sk.originY,
        dirX: sk.dirX,
        dirY: sk.dirY,
        label: `柱線 ${id} 立面圖 (斜軸 ${sk.angleDeg.toFixed(1)}°)`,
        isExplicit: false,
        tol: AUTO_GRID_TOL_M,
        skewSpan: { sMin: sk.sMin, sMax: sk.sMax },
      })
    );
  });

  // Pass 2: Exclusive nearest-parallel-axis assignment within each axis family (X-axes and Y-axes).
  // A frame may belong to both an orthogonal axis and a non-parallel skewed axis meeting at a corner,
  // but it is NEVER duplicated onto two distinct parallel axes (e.g. X1=0.00m and X2=0.25m).
  const assignFramesToFamily = (candidates: AxisCandidate[]) => {
    if (candidates.length === 0) return;

    const addFrameToCandidate = (cand: AxisCandidate, frameId: string, sI: number, sJ: number, nodeI?: string, nodeJ?: string) => {
      cand.frameIds.push(frameId);
      cand.sMin = Math.min(cand.sMin, sI, sJ);
      cand.sMax = Math.max(cand.sMax, sI, sJ);
      if (nodeI) cand.beamNodeIds.add(nodeI);
      if (nodeJ) cand.beamNodeIds.add(nodeJ);
    };

    const pickNonParallelBest = (
      hits: Array<{ cand: AxisCandidate; score: number; sI: number; sJ: number }>
    ): Array<{ cand: AxisCandidate; score: number; sI: number; sJ: number }> => {
      if (hits.length <= 1) return hits;
      hits.sort((a, b) => a.score - b.score);
      const chosen: typeof hits = [];
      for (const h of hits) {
        // Reject any hit that is parallel to an already-chosen strictly closer axis
        const hasCloserParallel = chosen.some(
          (c) =>
            Math.abs(c.cand.dirX * h.cand.dirX + c.cand.dirY * h.cand.dirY) > 0.995 &&
            h.score > c.score + 0.005
        );
        if (!hasCloserParallel) {
          chosen.push(h);
        }
      }
      return chosen;
    };

    // 2A. Assign beams and braces first (so beamNodeIds are known for columns)
    for (const f of model.frames) {
      if (f.type === 'column') continue;
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (!nI || !nJ) continue;

      const hits: Array<{ cand: AxisCandidate; score: number; sI: number; sJ: number }> = [];
      for (const cand of candidates) {
        const dI = pointDistToAxis(nI.x, nI.y, cand);
        const dJ = pointDistToAxis(nJ.x, nJ.y, cand);
        if (dI > cand.tol || dJ > cand.tol) continue;
        const sI = projectPointOnAxis(nI.x, nI.y, cand);
        const sJ = projectPointOnAxis(nJ.x, nJ.y, cand);
        if (cand.isSkewed && cand.skewSpan) {
          const inSpan =
            Math.min(sI, sJ) >= cand.skewSpan.sMin - 0.6 &&
            Math.max(sI, sJ) <= cand.skewSpan.sMax + 0.6;
          if (!inSpan) continue;
        }
        hits.push({ cand, score: Math.max(dI, dJ), sI, sJ });
      }
      for (const h of pickNonParallelBest(hits)) {
        addFrameToCandidate(h.cand, f.id, h.sI, h.sJ, f.type === 'beam' ? f.nodeI : undefined, f.type === 'beam' ? f.nodeJ : undefined);
      }
    }

    // 2B. Assign columns with strict cut-plane tolerance + nearest-parallel-axis exclusivity
    for (const f of model.frames) {
      if (f.type !== 'column') continue;
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (!nI || !nJ) continue;
      const horizLean = Math.hypot(nJ.x - nI.x, nJ.y - nI.y);

      const hits: Array<{ cand: AxisCandidate; score: number; sI: number; sJ: number }> = [];
      for (const cand of candidates) {
        const dI = pointDistToAxis(nI.x, nI.y, cand);
        const dJ = pointDistToAxis(nJ.x, nJ.y, cand);
        const sI = projectPointOnAxis(nI.x, nI.y, cand);
        const sJ = projectPointOnAxis(nJ.x, nJ.y, cand);

        if (cand.isSkewed && cand.skewSpan) {
          const inSpan =
            Math.min(sI, sJ) >= cand.skewSpan.sMin - 0.6 &&
            Math.max(sI, sJ) <= cand.skewSpan.sMax + 0.6;
          if (!inSpan) continue;
        }

        const sharesAxisBeamNode =
          cand.beamNodeIds.has(f.nodeI) || cand.beamNodeIds.has(f.nodeJ);
        const effectiveTol = sharesAxisBeamNode ? Math.max(cand.tol, AUTO_GRID_TOL_M) : cand.tol;

        let matched = false;
        let score = Infinity;
        if (dI <= effectiveTol && dJ <= effectiveTol) {
          matched = true;
          score = Math.max(dI, dJ);
        } else if (
          horizLean > 0.05 &&
          (dI <= effectiveTol || dJ <= effectiveTol) &&
          Math.abs(sI - sJ) <= Math.max(effectiveTol, AUTO_GRID_TOL_M)
        ) {
          matched = true;
          score = Math.min(dI, dJ) + 0.005;
        }

        if (matched) {
          hits.push({ cand, score, sI, sJ });
        }
      }

      for (const h of pickNonParallelBest(hits)) {
        addFrameToCandidate(h.cand, f.id, h.sI, h.sJ);
      }
    }
  };

  assignFramesToFamily(xCandidates);
  assignFramesToFamily(yCandidates);

  const finalizeCandidates = (candidates: AxisCandidate[]): GridAxisDef[] =>
    candidates
      .filter((c) => c.frameIds.length > 0 || !c.isExplicit)
      .map((c) => ({
        id: c.id,
        direction: c.direction,
        coord: c.coord,
        isSkewed: c.isSkewed,
        angleDeg: c.angleDeg,
        originX: c.originX,
        originY: c.originY,
        dirX: c.dirX,
        dirY: c.dirY,
        sMin: Number((Number.isFinite(c.sMin) ? c.sMin : (c.skewSpan?.sMin ?? 0)).toFixed(3)),
        sMax: Number((Number.isFinite(c.sMax) ? c.sMax : (c.skewSpan?.sMax ?? 10)).toFixed(3)),
        label: c.label,
        frameIds: c.frameIds,
      }));

  const xAxes = finalizeCandidates(xCandidates);
  const yAxes = finalizeCandidates(yCandidates);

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
