import { CaseResults, FrameDef, NodeDef, StoryDef, StructuralModel } from '../types/structural';
import {
  BeamElevationRowData,
  buildColumnToColumnBeamChain,
  buildRebarDesignFromMidas,
  ColumnRebarDesignResult,
  ConcreteDesignParams,
  designMemberRebar,
  findContinuousBeamChain,
  getContinuousBeamJointColumns,
} from './twConcreteCode';

export interface GridAxisDef {
  id: string; // e.g. 'X1', 'X2', 'Y1', 'Y2'
  direction: 'X' | 'Y'; // 'X' => constant x coordinate (column line X1); 'Y' => constant y coordinate (column line Y1)
  coord: number; // meters
  label: string; // e.g. '柱線 X1 立面圖'
  frameIds: string[];
}

export interface PlanSheetItem {
  id: string;
  story: string;
  elevation: number;
  height: number;
  label: string; // e.g. 'Roof結構平面圖' or '4F結構平面圖'
  beamCount: number;
  columnCount: number;
}

export interface ElevationSheetItem {
  id: string;
  axisId: string; // 'X1', 'Y1'
  direction: 'X' | 'Y';
  coord: number;
  label: string; // e.g. '柱線 X1 立面圖'
  frameCount: number;
}

export interface BeamScheduleSheetItem {
  id: string;
  kind: 'girder' | 'secondary';
  groupIndex: number; // 1-based group index
  pageIndex: number; // 1-based sub-page index within group
  label: string; // e.g. '大梁縱向配筋表 (1-1)'
  axisSummary: string; // e.g. 'Y1 軸 · RF ~ 6F'
  stories: string[];
  rows: BeamElevationRowData[];
  primaryFrameId: string | null;
}

export interface ColumnStackEntry {
  stackId: string; // e.g. 'C1'
  gridTag: string; // e.g. 'X1-Y1'
  x: number;
  y: number;
  byStory: Record<string, { frame: FrameDef; design: ColumnRebarDesignResult }>;
}

export interface ColumnScheduleSheetItem {
  id: string;
  pageNumber: number; // 1-based
  label: string; // e.g. '柱斷面表 (1)'
  rangeSummary: string; // e.g. 'C1 ~ C5'
  stacks: ColumnStackEntry[];
  stories: string[]; // top-to-bottom
  primaryFrameId: string | null;
}

export interface DrawingCatalog {
  storiesTopDown: StoryDef[];
  xAxes: GridAxisDef[];
  yAxes: GridAxisDef[];
  plans: PlanSheetItem[];
  elevations: ElevationSheetItem[];
  girderSheets: BeamScheduleSheetItem[];
  secondaryBeamSheets: BeamScheduleSheetItem[];
  columnSheets: ColumnScheduleSheetItem[];
}

const GRID_TOL_M = 0.35;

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

function findNearestAxis(coord: number, axes: GridAxisDef[], tol = 0.45): GridAxisDef | null {
  let best: GridAxisDef | null = null;
  let bestDist = Infinity;
  for (const ax of axes) {
    const d = Math.abs(ax.coord - coord);
    if (d <= tol && d < bestDist) {
      bestDist = d;
      best = ax;
    }
  }
  return best;
}

/** Return unique structural stories ordered strictly top-to-bottom (highest elevation first) */
export function getModelStoriesTopDown(model: StructuralModel): StoryDef[] {
  const beamStorySet = new Set(
    model.frames.filter((f) => f.type === 'beam').map((f) => f.story)
  );
  const colStorySet = new Set(
    model.frames.filter((f) => f.type === 'column').map((f) => f.story)
  );

  const uniqueMap = new Map<string, StoryDef>();
  for (const st of model.stories) {
    if (!uniqueMap.has(st.name)) {
      uniqueMap.set(st.name, st);
    }
  }

  // Filter out pure BASE level when there are actual floor stories with beams/columns
  let list = Array.from(uniqueMap.values());
  if (list.length > 1) {
    const filtered = list.filter((st) => {
      const isBaseName = /^(base|gl|0f|ground)$/i.test(st.name.trim());
      if (isBaseName && !beamStorySet.has(st.name) && !colStorySet.has(st.name)) {
        return false;
      }
      return true;
    });
    if (filtered.length > 0) list = filtered;
  }

  return list.sort((a, b) => b.elevation - a.elevation);
}

/**
 * Extract primary X1..Xm (horizontal lines, constant Y, running along X)
 * and Y1..Yn (vertical lines, constant X, running along Y) column grid axes
 * matching Taiwan structural CAD convention (e.g. Y1~Y6 top/bottom, X1~X4 left/right).
 * Filters out single-column orphan coordinates created by sloped/angled boundary bays.
 */
export function extractModelGridAxes(model: StructuralModel): {
  xAxes: GridAxisDef[];
  yAxes: GridAxisDef[];
} {
  const nodeMap = new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n]));
  const colFrames = model.frames.filter((f) => f.type === 'column');
  const beamFrames = model.frames.filter((f) => f.type === 'beam');

  // Collect unique column plan positions (x, y)
  const colPlanPts: Array<{ x: number; y: number }> = [];
  for (const cf of colFrames) {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    const ref = nI || nJ;
    if (!ref) continue;
    const exists = colPlanPts.some(
      (p) => Math.hypot(p.x - ref.x, p.y - ref.y) <= GRID_TOL_M
    );
    if (!exists) {
      colPlanPts.push({ x: ref.x, y: ref.y });
    }
  }
  const sourcePts =
    colPlanPts.length > 0
      ? colPlanPts
      : model.nodes.map((n) => ({ x: n.x, y: n.y }));

  const rawConstX = clusterCoords(sourcePts.map((p) => p.x));
  const rawConstY = clusterCoords(sourcePts.map((p) => p.y));

  // Keep only true primary grid lines (>= 2 distinct column plan positions OR >= 1 beam running along that line)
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

  const yAxisCoords = filterPrimaryConstX(rawConstX); // Vertical lines (constant X) => Y1..Y6
  const xAxisCoords = filterPrimaryConstY(rawConstY); // Horizontal lines (constant Y) => X1..X4

  const xAxes: GridAxisDef[] = xAxisCoords.map((coord, idx) => {
    const id = `X${idx + 1}`;
    const frameIds = model.frames
      .filter((f) => {
        const nI = nodeMap.get(f.nodeI);
        const nJ = nodeMap.get(f.nodeJ);
        if (!nI || !nJ) return false;
        return Math.abs(nI.y - coord) <= GRID_TOL_M && Math.abs(nJ.y - coord) <= GRID_TOL_M;
      })
      .map((f) => f.id);
    return {
      id,
      direction: 'X',
      coord,
      label: `柱線 ${id} 立面圖`,
      frameIds,
    };
  });

  const yAxes: GridAxisDef[] = yAxisCoords.map((coord, idx) => {
    const id = `Y${idx + 1}`;
    const frameIds = model.frames
      .filter((f) => {
        const nI = nodeMap.get(f.nodeI);
        const nJ = nodeMap.get(f.nodeJ);
        if (!nI || !nJ) return false;
        return Math.abs(nI.x - coord) <= GRID_TOL_M && Math.abs(nJ.x - coord) <= GRID_TOL_M;
      })
      .map((f) => f.id);
    return {
      id,
      direction: 'Y',
      coord,
      label: `柱線 ${id} 立面圖`,
      frameIds,
    };
  });

  return { xAxes, yAxes };
}

function isSecondaryBeamLabel(label: string, section: string): boolean {
  const lbl = (label || '').trim();
  const sec = (section || '').trim();
  if (/(?:^|[-_\s])(sb|s-b|sub)\d*/i.test(lbl)) return true;
  if (/(?:^|[-_\s])(sb|s-b)\d*/i.test(sec)) return true;
  if (/小梁/.test(lbl) || /小梁/.test(sec)) return true;
  return false;
}

/**
 * Build the complete Taiwan RC CAD Drawing Tree Catalog:
 * - 一般事項 (handled as root leaf)
 * - 平面圖 ({story}結構平面圖, top-down)
 * - 立面圖 (柱線 X1..Xn / Y1..Ym 立面圖)
 * - 構件列表:
 *   - 大梁縱向配筋表 (g-p)
 *   - 小梁縱向配筋表 (g-p)
 *   - 柱斷面表 (p)
 */
export function buildDrawingCatalog(
  model: StructuralModel,
  activeResults: CaseResults | null | undefined,
  rebarSourceMode: 'midas' | 'recalc',
  params: ConcreteDesignParams
): DrawingCatalog {
  const storiesTopDown = getModelStoriesTopDown(model);
  const { xAxes, yAxes } = extractModelGridAxes(model);
  const nodeMap = new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n]));
  const topElevation =
    storiesTopDown.length > 0 ? storiesTopDown[0].elevation : 0;

  // 1. Structural Plans (平面圖)
  const plans: PlanSheetItem[] = storiesTopDown.map((st) => {
    const beamCount = model.frames.filter((f) => f.type === 'beam' && f.story === st.name).length;
    const columnCount = model.frames.filter((f) => f.type === 'column' && f.story === st.name).length;
    return {
      id: `plan:${st.name}`,
      story: st.name,
      elevation: st.elevation,
      height: st.height,
      label: `${st.name}結構平面圖`,
      beamCount,
      columnCount,
    };
  });

  // 2. Grid Line Elevations (立面圖)
  const elevations: ElevationSheetItem[] = [...xAxes, ...yAxes].map((ax) => ({
    id: `elev:${ax.id}`,
    axisId: ax.id,
    direction: ax.direction,
    coord: ax.coord,
    label: ax.label,
    frameCount: ax.frameIds.length,
  }));

  // 3. Beam Longitudinal Schedules: classify unique planar beam lines into 大梁 (girder) & 小梁 (secondary)
  interface PlanarBeamLine {
    key: string;
    axisLabel: string;
    sortDir: number; // 0 for X-running (along Y-axis grid line), 1 for Y-running (along X-axis grid line), 2 for skewed
    sortCoord: number;
    isSecondary: boolean;
    rows: BeamElevationRowData[];
  }

  const visitedBeamIds = new Set<string>();
  const lineMap = new Map<
    string,
    {
      axisLabel: string;
      sortDir: number;
      sortCoord: number;
      hasAnyColSupport: boolean;
      allSecondaryLabels: boolean;
      rowsByStory: Map<string, BeamElevationRowData>;
    }
  >();

  // Traverse beams story-by-story (top-down) so every continuous beam chain is visited once per story
  const beamFrames = model.frames.filter((f) => f.type === 'beam');
  const storyRank = new Map<string, number>();
  storiesTopDown.forEach((s, idx) => storyRank.set(s.name, idx));
  const sortedBeamFrames = [...beamFrames].sort((a, b) => {
    const ra = storyRank.get(a.story) ?? 999;
    const rb = storyRank.get(b.story) ?? 999;
    if (ra !== rb) return ra - rb;
    return a.label.localeCompare(b.label, undefined, { numeric: true });
  });

  for (const seed of sortedBeamFrames) {
    if (visitedBeamIds.has(seed.id)) continue;
    const chain = findContinuousBeamChain(model, seed);
    for (const cf of chain) visitedBeamIds.add(cf.id);
    if (chain.length === 0) continue;

    // Determine canonical planar line key & axis label
    const firstI = nodeMap.get(chain[0].nodeI);
    const firstJ = nodeMap.get(chain[0].nodeJ);
    if (!firstI || !firstJ) continue;
    const dx = firstJ.x - firstI.x;
    const dy = firstJ.y - firstI.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;
    let ux = dx / len;
    let uy = dy / len;
    if (ux < -0.02 || (Math.abs(ux) <= 0.02 && uy < 0)) {
      ux = -ux;
      uy = -uy;
    }
    const nx = -uy;
    const ny = ux;
    const midX = (firstI.x + firstJ.x) / 2;
    const midY = (firstI.y + firstJ.y) / 2;
    const perpOffset = midX * nx + midY * ny;

    let lineKey: string;
    let axisLabel: string;
    let sortDir = 2;
    let sortCoord = perpOffset;

    if (Math.abs(uy) < 0.08) {
      // Runs along X (constant Y => lies on an X-grid line X1..Xm)
      const matchedX = findNearestAxis(midY, xAxes);
      const qCoord = matchedX ? matchedX.coord : Math.round(midY * 2) / 2;
      lineKey = `HORIZ_X:${qCoord.toFixed(2)}`;
      axisLabel = matchedX ? `${matchedX.id} 軸` : `Y=${qCoord.toFixed(1)}m`;
      sortDir = 0;
      sortCoord = qCoord;
    } else if (Math.abs(ux) < 0.08) {
      // Runs along Y (constant X => lies on a Y-grid line Y1..Yn)
      const matchedY = findNearestAxis(midX, yAxes);
      const qCoord = matchedY ? matchedY.coord : Math.round(midX * 2) / 2;
      lineKey = `VERT_Y:${qCoord.toFixed(2)}`;
      axisLabel = matchedY ? `${matchedY.id} 軸` : `X=${qCoord.toFixed(1)}m`;
      sortDir = 1;
      sortCoord = qCoord;
    } else {
      const angBucket = Math.round((Math.atan2(uy, ux) * 180) / Math.PI / 5) * 5;
      lineKey = `DIAG:${angBucket}:${(Math.round(perpOffset * 2) / 2).toFixed(2)}`;
      axisLabel = `斜向軸 ${chain[0].label}`;
      sortDir = 2;
      sortCoord = perpOffset;
    }

    // Check actual column support on this chain
    const rawJoints = getContinuousBeamJointColumns(model, chain);
    const hasActualCol = rawJoints.some((j) => {
      if (!j.hasColumn) return false;
      // Check if supported by an actual column vs perpendicular girder
      if (j.columnLabel && /^(g|b|sb)/i.test(j.columnLabel)) return false;
      return true;
    });
    // Also double-check directly via column node proximity so secondary beams framing into girders are accurately detected
    const colNodeCoords = new Set<string>();
    for (const cf of model.frames) {
      if (cf.type !== 'column') continue;
      const cnI = nodeMap.get(cf.nodeI);
      const cnJ = nodeMap.get(cf.nodeJ);
      if (cnI) colNodeCoords.add(`${Math.round(cnI.x * 2)}:${Math.round(cnI.y * 2)}`);
      if (cnJ) colNodeCoords.add(`${Math.round(cnJ.x * 2)}:${Math.round(cnJ.y * 2)}`);
    }
    const touchesAnyColumn = chain.some((bf) => {
      const bI = nodeMap.get(bf.nodeI);
      const bJ = nodeMap.get(bf.nodeJ);
      const hitI = bI ? colNodeCoords.has(`${Math.round(bI.x * 2)}:${Math.round(bI.y * 2)}`) : false;
      const hitJ = bJ ? colNodeCoords.has(`${Math.round(bJ.x * 2)}:${Math.round(bJ.y * 2)}`) : false;
      return hitI || hitJ;
    });

    const chainIsExplicitSecondary = chain.every((bf) => isSecondaryBeamLabel(bf.label, bf.section));
    const merged = buildColumnToColumnBeamChain(
      model,
      chain,
      chain[0].id,
      activeResults,
      rebarSourceMode,
      params
    );
    if (merged.bays.length === 0) continue;

    const storyObj = storiesTopDown.find((s) => s.name === seed.story);
    const elev = storyObj ? storyObj.elevation : (firstI.z + firstJ.z) / 2;
    const isTopStory =
      Math.abs(elev - topElevation) < 0.05 || /^(rf|roof|r\d*f?)$/i.test(seed.story.trim());

    const row: BeamElevationRowData = {
      story: seed.story,
      elevation: elev,
      isTopStory,
      isActiveStory: false,
      spans: merged.bays,
      jointSupports: merged.jointSupports,
      jointLabels: merged.jointLabels,
      jointWidthsCm: merged.jointWidthsCm,
    };

    let entry = lineMap.get(lineKey);
    if (!entry) {
      entry = {
        axisLabel,
        sortDir,
        sortCoord,
        hasAnyColSupport: touchesAnyColumn && hasActualCol,
        allSecondaryLabels: chainIsExplicitSecondary,
        rowsByStory: new Map(),
      };
      lineMap.set(lineKey, entry);
    } else {
      if (touchesAnyColumn && hasActualCol) entry.hasAnyColSupport = true;
      if (!chainIsExplicitSecondary) entry.allSecondaryLabels = false;
    }

    // Keep the chain with more spans if a story had disconnected segments on the same line
    const existingRow = entry.rowsByStory.get(seed.story);
    if (!existingRow || row.spans.length > existingRow.spans.length) {
      entry.rowsByStory.set(seed.story, row);
    }
  }

  const allPlanarLines: PlanarBeamLine[] = Array.from(lineMap.entries())
    .map(([key, val]) => {
      const rows = Array.from(val.rowsByStory.values()).sort(
        (a, b) => b.elevation - a.elevation
      );
      const isSecondary = val.allSecondaryLabels || !val.hasAnyColSupport;
      return {
        key,
        axisLabel: val.axisLabel,
        sortDir: val.sortDir,
        sortCoord: val.sortCoord,
        isSecondary,
        rows,
      };
    })
    .filter((ln) => ln.rows.length > 0)
    .sort((a, b) => {
      if (a.sortDir !== b.sortDir) return a.sortDir - b.sortDir;
      return a.sortCoord - b.sortCoord;
    });

  const girderLines = allPlanarLines.filter((l) => !l.isSecondary);
  const secondaryLines = allPlanarLines.filter((l) => l.isSecondary);

  const paginateBeamLines = (
    lines: PlanarBeamLine[],
    kind: 'girder' | 'secondary',
    rowsPerSheet = 3
  ): BeamScheduleSheetItem[] => {
    const sheets: BeamScheduleSheetItem[] = [];
    const prefix = kind === 'girder' ? '大梁縱向配筋表' : '小梁縱向配筋表';
    lines.forEach((line, lineIdx) => {
      const groupIdx = lineIdx + 1;
      for (let offset = 0, p = 1; offset < line.rows.length; offset += rowsPerSheet, p++) {
        const slice = line.rows.slice(offset, offset + rowsPerSheet).map((r, idx) => ({
          ...r,
          isActiveStory: idx === 0,
        }));
        const stories = slice.map((r) => r.story);
        const storySpanStr =
          stories.length > 1
            ? `${stories[0]}~${stories[stories.length - 1]}`
            : stories[0] || '';
        const primaryFrameId = slice[0]?.spans[0]?.frameId ?? null;
        sheets.push({
          id: `${kind}:${groupIdx}-${p}`,
          kind,
          groupIndex: groupIdx,
          pageIndex: p,
          label: `${prefix} (${groupIdx}-${p})`,
          axisSummary: `${line.axisLabel} · ${storySpanStr}`,
          stories,
          rows: slice,
          primaryFrameId,
        });
      }
    });
    return sheets;
  };

  const girderSheets = paginateBeamLines(girderLines, 'girder', 3);
  const secondaryBeamSheets = paginateBeamLines(secondaryLines, 'secondary', 3);

  // If no secondary beams exist in the model, provide one clear empty sheet matching the tree structure
  if (secondaryBeamSheets.length === 0) {
    secondaryBeamSheets.push({
      id: 'secondary:1-1',
      kind: 'secondary',
      groupIndex: 1,
      pageIndex: 1,
      label: '小梁縱向配筋表 (1-1)',
      axisSummary: '無獨立小梁',
      stories: [],
      rows: [],
      primaryFrameId: null,
    });
  }

  // 4. Column Cross-Section Schedules (柱斷面表 (1), (2), ...)
  const colFrames = model.frames.filter((f) => f.type === 'column');
  const colClusters: Array<{
    x: number;
    y: number;
    frames: FrameDef[];
  }> = [];

  for (const cf of colFrames) {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    if (!nI || !nJ) continue;
    const cx = (nI.x + nJ.x) / 2;
    const cy = (nI.y + nJ.y) / 2;
    let found = colClusters.find(
      (c) => Math.hypot(c.x - cx, c.y - cy) <= GRID_TOL_M
    );
    if (!found) {
      found = { x: cx, y: cy, frames: [] };
      colClusters.push(found);
    }
    found.frames.push(cf);
  }

  // Sort column stacks neatly by Y ascending then X ascending
  colClusters.sort((a, b) => {
    if (Math.abs(a.y - b.y) > GRID_TOL_M) return a.y - b.y;
    return a.x - b.x;
  });

  const allStacks: ColumnStackEntry[] = colClusters
    .map((cl, idx) => {
      const axY = findNearestAxis(cl.x, yAxes);
      const axX = findNearestAxis(cl.y, xAxes);
      const gridTag =
        axY && axX
          ? `${axY.id}-${axX.id}`
          : `(${cl.x.toFixed(1)},${cl.y.toFixed(1)})`;
      const byStory: Record<string, { frame: FrameDef; design: ColumnRebarDesignResult }> = {};

      for (const fr of cl.frames) {
        const force = activeResults?.frameForces[fr.id] || null;
        const mRebar = model.midasRebarByFrame?.[fr.id];
        let design: ColumnRebarDesignResult | null = null;
        if (rebarSourceMode === 'midas' && mRebar && mRebar.kind === 'column') {
          const built = buildRebarDesignFromMidas(fr, mRebar, force, params);
          if (built.kind === 'column') design = built;
        } else if (force) {
          const built = designMemberRebar(fr, force, params);
          if (built.kind === 'column') design = built;
        }
        if (design) {
          byStory[fr.story] = { frame: fr, design };
        }
      }

      return {
        stackId: `C${idx + 1}`,
        gridTag,
        x: cl.x,
        y: cl.y,
        byStory,
      };
    })
    .filter((st) => Object.keys(st.byStory).length > 0);

  const COLS_PER_SHEET = 5;
  const columnStories = storiesTopDown
    .map((s) => s.name)
    .filter((sName) => allStacks.some((st) => Boolean(st.byStory[sName])));

  const columnSheets: ColumnScheduleSheetItem[] = [];
  for (let i = 0, page = 1; i < allStacks.length; i += COLS_PER_SHEET, page++) {
    const slice = allStacks.slice(i, i + COLS_PER_SHEET);
    const firstStack = slice[0];
    const lastStack = slice[slice.length - 1];
    let primaryFrameId: string | null = null;
    for (const stName of columnStories) {
      if (firstStack?.byStory[stName]) {
        primaryFrameId = firstStack.byStory[stName].frame.id;
        break;
      }
    }
    columnSheets.push({
      id: `col-sheet:${page}`,
      pageNumber: page,
      label: `柱斷面表 (${page})`,
      rangeSummary:
        slice.length === 1
          ? firstStack.stackId
          : `${firstStack.stackId} ~ ${lastStack.stackId}`,
      stacks: slice,
      stories: columnStories,
      primaryFrameId,
    });
  }

  return {
    storiesTopDown,
    xAxes,
    yAxes,
    plans,
    elevations,
    girderSheets,
    secondaryBeamSheets,
    columnSheets,
  };
}
