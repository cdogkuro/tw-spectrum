import {
  CaseResults,
  FrameDef,
  getMidasRebarForFrame,
  MidasRebarSortMode,
  NodeDef,
  StoryDef,
  StructuralModel,
} from '../types/structural';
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

import {
  AxisLineGeom,
  extractModelGridAxes,
  findNearestAxisForPoint,
  findNearestOrthogonalAxis,
  GRID_TOL_M,
  GridAxisDef,
  intersectGridAxes,
  pointDistToAxis,
  projectPointOnAxis,
  resolveBeamJointAxisLabels,
} from './gridAxes';

export {
  extractModelGridAxes,
  GRID_TOL_M,
  intersectGridAxes,
  pointDistToAxis,
  projectPointOnAxis,
  resolveBeamJointAxisLabels,
};
export type { AxisLineGeom, GridAxisDef };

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
  axisId: string; // 'X1', 'Y1', 'Y5', ...
  direction: 'X' | 'Y';
  coord: number;
  isSkewed?: boolean;
  angleDeg?: number;
  originX: number;
  originY: number;
  dirX: number;
  dirY: number;
  sMin: number;
  sMax: number;
  label: string; // e.g. '柱線 X1 立面圖'
  frameIds: string[];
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

export interface ColumnStackStoryCell {
  frame: FrameDef;
  design: ColumnRebarDesignResult;
  /** All column frame IDs merged into this schedule cell (e.g., all C1 columns on 4F in Sorted by Property mode) */
  memberIds?: string[];
}

export interface ColumnStackEntry {
  stackId: string; // Real column designation from model/section, e.g. 'C1', 'C2', 'C3'
  gridTag: string; // e.g. 'X3-Y3' or 'X1-Y1, X3-Y1 等 12 處'
  /** Full list of grid positions sharing this merged column designation */
  gridTags?: string[];
  x: number;
  y: number;
  /** Representative Midas Gen Beta Angle (deg) for this column stack */
  betaAngleDeg?: number;
  /** Which Midas local axis ('z' or 'y') maps to Global X on this stack */
  localAxisX?: 'z' | 'y';
  /** Which Midas local axis ('y' or 'z') maps to Global Y on this stack */
  localAxisY?: 'y' | 'z';
  byStory: Record<string, ColumnStackStoryCell>;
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

export interface FrameDrawingMatch {
  drawingId: string;
  sheetLabel: string;
  sheetKind: 'girder' | 'secondary' | 'column' | 'elevation' | 'plan';
  axisSummary?: string;
}

/**
 * Resolve columns that physically appear on a floor framing plan for `planStory` at `planElevation`:
 * - Under Taiwan floor-level convention (2F slab to 3F slab = 2F column), a floor plan (e.g. 2F結構平面圖)
 *   shows the columns belonging to that story (`fr.story === planStory`, rising from 2F slab to 3F slab),
 *   so selecting or double-clicking a column on 2F plan opens the 2F column section (not 1F).
 * - Under standard story-top naming (BASE=0m, 1F=4.2m, ...), `fr.story === planStory` likewise matches
 *   the exact columns of that story.
 * - For a Roof / top-most floor plan (e.g. RF結構平面圖) where no columns belong to `RF` or rise above it,
 *   fall back to the top-story columns supporting the roof slab (`topZ ≈ planElevation`).
 */
export function getColumnsForPlanStory(
  model: StructuralModel,
  planStory: string,
  planElevation: number
): FrameDef[] {
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const allCols = model.frames.filter((f) => f.type === 'column');
  const targetStoryKey = planStory.trim().toUpperCase();

  // 1. Primary: columns whose normalized story matches this floor plan
  const matchingStory = allCols.filter(
    (cf) => cf.story.trim().toUpperCase() === targetStoryKey
  );
  if (matchingStory.length > 0) return matchingStory;

  // 2. Geometric fallback: columns rising from this floor elevation (botZ ≈ planElevation)
  const risingAbove = allCols.filter((cf) => {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    if (!nI || !nJ) return false;
    return Math.abs(Math.min(nI.z, nJ.z) - planElevation) <= 0.25;
  });
  if (risingAbove.length > 0) return risingAbove;

  // 3. Top-most / Roof plan fallback (no columns above): show columns supporting this slab
  return allCols.filter((cf) => {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    if (!nI || !nJ) return false;
    return Math.abs(Math.max(nI.z, nJ.z) - planElevation) <= 0.25;
  });
}

/**
 * Resolve the exact CAD drawing sheet in DrawingCatalog that contains a given 3D frame member:
 * - Beams  -> 大梁縱向配筋表 / 小梁縱向配筋表 (matching frameId or mergedFrameIds)
 * - Columns -> 柱斷面表 (matching any story stack cell)
 * - Braces / fallback -> 柱線立面圖 or 結構平面圖
 */
export function findDrawingSheetForFrame(
  catalog: DrawingCatalog,
  frame: FrameDef | null | undefined
): FrameDrawingMatch | null {
  if (!frame) return null;

  if (frame.type === 'column') {
    const colSheet = catalog.columnSheets.find((cs) =>
      cs.stacks.some((st) =>
        Object.values(st.byStory).some(
          (entry) => entry.frame.id === frame.id || Boolean(entry.memberIds?.includes(frame.id))
        )
      )
    );
    if (colSheet) {
      return {
        drawingId: colSheet.id,
        sheetLabel: colSheet.label,
        sheetKind: 'column',
        axisSummary: colSheet.rangeSummary,
      };
    }
  }

  if (frame.type === 'beam') {
    const girderSheet = catalog.girderSheets.find((bs) =>
      bs.rows.some((r) =>
        r.spans.some(
          (sp) => sp.frameId === frame.id || Boolean(sp.mergedFrameIds?.includes(frame.id))
        )
      )
    );
    if (girderSheet) {
      return {
        drawingId: girderSheet.id,
        sheetLabel: girderSheet.label,
        sheetKind: 'girder',
        axisSummary: girderSheet.axisSummary,
      };
    }

    const secondarySheet = catalog.secondaryBeamSheets.find((bs) =>
      bs.rows.some((r) =>
        r.spans.some(
          (sp) => sp.frameId === frame.id || Boolean(sp.mergedFrameIds?.includes(frame.id))
        )
      )
    );
    if (secondarySheet) {
      return {
        drawingId: secondarySheet.id,
        sheetLabel: secondarySheet.label,
        sheetKind: 'secondary',
        axisSummary: secondarySheet.axisSummary,
      };
    }
  }

  // Fallback for braces (non-RC-schedule members): grid elevation -> story plan
  if (frame.type === 'brace') {
    const elevSheet = catalog.elevations.find((e) => e.frameIds.includes(frame.id));
    if (elevSheet) {
      return {
        drawingId: elevSheet.id,
        sheetLabel: elevSheet.label,
        sheetKind: 'elevation',
      };
    }

    const planSheet = catalog.plans.find((p) => p.story === frame.story);
    if (planSheet) {
      return {
        drawingId: planSheet.id,
        sheetLabel: planSheet.label,
        sheetKind: 'plan',
      };
    }
  }

  return null;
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
 * - 立面圖 (柱線 X1..Xn / Y1..Ym 立面圖，含斜向柱線)
 * - 構件列表:
 *   - 大梁縱向配筋表 (g-p)
 *   - 小梁縱向配筋表 (g-p)
 *   - 柱斷面表 (p)
 */
export function buildDrawingCatalog(
  model: StructuralModel,
  activeResults: CaseResults | null | undefined,
  rebarSourceMode: 'midas' | 'recalc',
  params: ConcreteDesignParams,
  midasSortMode: MidasRebarSortMode = 'property'
): DrawingCatalog {
  const storiesTopDown = getModelStoriesTopDown(model);
  const { xAxes, yAxes } = extractModelGridAxes(model);
  const nodeMap = new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n]));
  const topElevation =
    storiesTopDown.length > 0 ? storiesTopDown[0].elevation : 0;

  // 1. Structural Plans (平面圖)
  const plans: PlanSheetItem[] = storiesTopDown.map((st) => {
    const beamCount = model.frames.filter((f) => f.type === 'beam' && f.story === st.name).length;
    const columnCount = getColumnsForPlanStory(model, st.name, st.elevation).length;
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
    isSkewed: ax.isSkewed,
    angleDeg: ax.angleDeg,
    originX: ax.originX,
    originY: ax.originY,
    dirX: ax.dirX,
    dirY: ax.dirY,
    sMin: ax.sMin,
    sMax: ax.sMax,
    label: ax.label,
    frameIds: ax.frameIds,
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
      // Runs along X (constant Y => lies on an orthogonal Y-grid line)
      const matchedY = findNearestOrthogonalAxis(midY, yAxes);
      const qCoord = matchedY ? matchedY.coord : Math.round(midY * 2) / 2;
      lineKey = `HORIZ_Y:${qCoord.toFixed(2)}`;
      axisLabel = matchedY ? `${matchedY.id} 軸` : `Y=${qCoord.toFixed(1)}m`;
      sortDir = 0;
      sortCoord = qCoord;
    } else if (Math.abs(ux) < 0.08) {
      // Runs along Y (constant X => lies on an orthogonal X-grid line)
      const matchedX = findNearestOrthogonalAxis(midX, xAxes);
      const qCoord = matchedX ? matchedX.coord : Math.round(midX * 2) / 2;
      lineKey = `VERT_X:${qCoord.toFixed(2)}`;
      axisLabel = matchedX ? `${matchedX.id} 軸` : `X=${qCoord.toFixed(1)}m`;
      sortDir = 1;
      sortCoord = qCoord;
    } else {
      const matchedSkew = [...yAxes, ...xAxes].find(
        (ax) =>
          ax.isSkewed &&
          Math.abs(ax.dirX * ux + ax.dirY * uy) > 0.98 &&
          pointDistToAxis(midX, midY, ax) <= 0.45
      );
      if (matchedSkew) {
        lineKey = `SKEW:${matchedSkew.id}`;
        axisLabel = `${matchedSkew.id} 軸 (斜軸)`;
        sortDir = matchedSkew.direction === 'Y' ? 0 : 1;
        sortCoord = 1000 + matchedSkew.coord;
      } else {
        const angBucket = Math.round((Math.atan2(uy, ux) * 180) / Math.PI / 5) * 5;
        lineKey = `DIAG:${angBucket}:${(Math.round(perpOffset * 2) / 2).toFixed(2)}`;
        axisLabel = `斜向軸 ${chain[0].label}`;
        sortDir = 2;
        sortCoord = perpOffset;
      }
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
      params,
      midasSortMode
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
      jointAxisLabels: merged.jointAxisLabels,
      jointWidthsCm: merged.jointWidthsCm,
      jointLowerSlopes: merged.jointLowerSlopes,
      jointUpperSlopes: merged.jointUpperSlopes,
      leftContinues: merged.leftContinues,
      rightContinues: merged.rightContinues,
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

  // Sort columns bottom-up so slanted upper columns anchor cleanly to their supporting lower column stack
  const sortedColFrames = [...colFrames].sort((a, b) => {
    const aI = nodeMap.get(a.nodeI);
    const aJ = nodeMap.get(a.nodeJ);
    const bI = nodeMap.get(b.nodeI);
    const bJ = nodeMap.get(b.nodeJ);
    const aMinZ = Math.min(aI?.z ?? 0, aJ?.z ?? 0);
    const bMinZ = Math.min(bI?.z ?? 0, bJ?.z ?? 0);
    return aMinZ - bMinZ;
  });

  for (const cf of sortedColFrames) {
    const nI = nodeMap.get(cf.nodeI);
    const nJ = nodeMap.get(cf.nodeJ);
    if (!nI || !nJ) continue;
    const nBot = nI.z <= nJ.z ? nI : nJ;
    const cx = nBot.x;
    const cy = nBot.y;
    let found = colClusters.find(
      (c) => Math.hypot(c.x - cx, c.y - cy) <= GRID_TOL_M
    );
    if (!found) {
      found = { x: cx, y: cy, frames: [] };
      colClusters.push(found);
    }
    found.frames.push(cf);
  }

  // Extract real column designation (e.g. 'C1', 'C2', 'C3', 'PC1') from Midas/ETABS section or label
  const extractColumnBaseName = (fr: FrameDef): string | null => {
    const rawSect = (fr.section || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    const isDimOnlySect = /^(?:C|COL|RC)?\d{2,3}\s*[xX×]\s*\d{2,3}$/i.test(rawSect);
    if (rawSect && !isDimOnlySect && !/^RC$/i.test(rawSect)) {
      return rawSect;
    }
    let lbl = (fr.label || '').trim();
    if (fr.story) {
      const storyPrefix = `${fr.story}-`;
      if (lbl.toUpperCase().startsWith(storyPrefix.toUpperCase())) {
        lbl = lbl.slice(storyPrefix.length).trim();
      }
    }
    // Strip Midas element-ID suffix like "C1-143" -> "C1"
    const dashIdMatch = lbl.match(/^([A-Za-z0-9_]+?)-\d+$/);
    if (dashIdMatch && /[A-Za-z]/.test(dashIdMatch[1])) {
      return dashIdMatch[1];
    }
    if (lbl && !/^\d+$/.test(lbl)) {
      return lbl;
    }
    return rawSect || null;
  };

  const formatGridTagList = (tags: string[]): string => {
    const uniq = Array.from(new Set(tags));
    if (uniq.length === 0) return '';
    if (uniq.length <= 2) return uniq.join(', ');
    return `${uniq[0]}, ${uniq[1]} 等 ${uniq.length} 處`;
  };

  const normalizeColBeta180 = (beta?: number): number => {
    const deg = Number.isFinite(beta) ? Math.round(beta as number) : 0;
    return ((deg % 180) + 180) % 180;
  };

  const colDesignSignature = (d: ColumnRebarDesignResult): string =>
    `${d.b}x${d.h}|${d.localAxisX ?? 'z'}:${normalizeColBeta180(d.betaAngleDeg)}|${d.nx}x${d.ny}|${d.totalBars}-${d.mainBar.size}|${d.stirrupBar.size}@${d.stirrupSpacingEndCm}/${d.stirrupSpacingMidCm}|${d.legsX}x${d.legsY}|${d.legsXMid ?? d.legsX}x${d.legsYMid ?? d.legsY}`;

  const stackOrientSignature = (byStory: Record<string, ColumnStackStoryCell>): string => {
    const keys = Array.from(
      new Set(
        Object.values(byStory).map(
          (cell) =>
            `${cell.design.localAxisX ?? 'z'}:${normalizeColBeta180(cell.design.betaAngleDeg)}`
        )
      )
    ).sort();
    return keys.join(',');
  };

  // Sort physical column clusters neatly by Y ascending then X ascending
  colClusters.sort((a, b) => {
    if (Math.abs(a.y - b.y) > GRID_TOL_M) return a.y - b.y;
    return a.x - b.x;
  });

  const physicalStacks: Array<ColumnStackEntry & { hasRealName: boolean }> = colClusters
    .map((cl, idx) => {
      const axX = findNearestAxisForPoint(cl.x, cl.y, xAxes);
      const axY = findNearestAxisForPoint(cl.x, cl.y, yAxes);
      const gridTag =
        axX && axY
          ? `${axX.id}-${axY.id}`
          : axX
            ? `${axX.id}-(${cl.y.toFixed(1)})`
            : axY
              ? `(${cl.x.toFixed(1)})-${axY.id}`
              : `(${cl.x.toFixed(1)},${cl.y.toFixed(1)})`;
      const byStory: Record<string, ColumnStackStoryCell> = {};
      const nameVotes = new Map<string, number>();

      for (const fr of cl.frames) {
        const force = activeResults?.frameForces[fr.id] || null;
        const mRebar = getMidasRebarForFrame(model, fr.id, midasSortMode);
        let design: ColumnRebarDesignResult | null = null;
        if (rebarSourceMode === 'midas' && mRebar && mRebar.kind === 'column') {
          const built = buildRebarDesignFromMidas(fr, mRebar, force, params);
          if (built.kind === 'column') design = built;
        } else if (force) {
          const built = designMemberRebar(fr, force, params);
          if (built.kind === 'column') design = built;
        }
        if (design) {
          byStory[fr.story] = { frame: fr, design, memberIds: [fr.id] };
          const baseName = extractColumnBaseName(fr);
          if (baseName) {
            nameVotes.set(baseName, (nameVotes.get(baseName) || 0) + 1);
          }
        }
      }

      let realName: string | null = null;
      let bestVotes = 0;
      for (const [nm, cnt] of nameVotes.entries()) {
        if (cnt > bestVotes) {
          bestVotes = cnt;
          realName = nm;
        }
      }

      const firstCell = Object.values(byStory)[0];
      return {
        stackId: realName || `C${idx + 1}`,
        hasRealName: Boolean(realName),
        gridTag,
        gridTags: [gridTag],
        x: cl.x,
        y: cl.y,
        betaAngleDeg: firstCell?.design.betaAngleDeg ?? 0,
        localAxisX: firstCell?.design.localAxisX ?? 'z',
        localAxisY: firstCell?.design.localAxisY ?? 'y',
        byStory,
      };
    })
    .filter((st) => Object.keys(st.byStory).length > 0);

  // In Midas "Sorted by Property" mode, merge physical column stacks ONLY when they share the exact same
  // column designation (e.g. C1, C2, C3), identical Midas local-axis orientation (Beta Angle / X(z) vs X(y)),
  // and identical story-by-story reinforcement — ensuring β=0° and β=90° columns are NEVER mixed.
  let allStacks: ColumnStackEntry[];
  const shouldMergeBySectionName = rebarSourceMode === 'midas' && midasSortMode === 'property';

  if (shouldMergeBySectionName) {
    const merged: ColumnStackEntry[] = [];
    for (const st of physicalStacks) {
      if (!st.hasRealName) {
        merged.push(st);
        continue;
      }
      const stOrientKey = stackOrientSignature(st.byStory);
      const compatible = merged.find((target) => {
        if (target.stackId !== st.stackId) return false;
        if (stackOrientSignature(target.byStory) !== stOrientKey) return false;
        for (const [storyName, cell] of Object.entries(st.byStory)) {
          const existing = target.byStory[storyName];
          if (
            existing &&
            colDesignSignature(existing.design) !== colDesignSignature(cell.design)
          ) {
            return false;
          }
        }
        return true;
      });
      if (compatible) {
        const nextTags = [...(compatible.gridTags ?? [compatible.gridTag]), st.gridTag];
        compatible.gridTags = Array.from(new Set(nextTags));
        compatible.gridTag = formatGridTagList(compatible.gridTags);
        for (const [storyName, cell] of Object.entries(st.byStory)) {
          const existing = compatible.byStory[storyName];
          if (existing) {
            const ids = new Set([
              ...(existing.memberIds ?? [existing.frame.id]),
              ...(cell.memberIds ?? [cell.frame.id]),
            ]);
            existing.memberIds = Array.from(ids);
          } else {
            compatible.byStory[storyName] = {
              frame: cell.frame,
              design: cell.design,
              memberIds: [...(cell.memberIds ?? [cell.frame.id])],
            };
          }
        }
      } else {
        merged.push({
          stackId: st.stackId,
          gridTag: st.gridTag,
          gridTags: [...(st.gridTags ?? [st.gridTag])],
          x: st.x,
          y: st.y,
          betaAngleDeg: st.betaAngleDeg,
          localAxisX: st.localAxisX,
          localAxisY: st.localAxisY,
          byStory: Object.fromEntries(
            Object.entries(st.byStory).map(([k, v]) => [
              k,
              { frame: v.frame, design: v.design, memberIds: [...(v.memberIds ?? [v.frame.id])] },
            ])
          ),
        });
      }
    }
    allStacks = merged;
  } else {
    allStacks = physicalStacks.map(({ hasRealName: _ignored, ...rest }) => rest);
  }

  // Sort stacks naturally by real column designation (C1 -> C2 -> C3 -> ...), then local-axis beta angle, then grid coordinates
  allStacks.sort((a, b) => {
    const nameCmp = a.stackId.localeCompare(b.stackId, undefined, { numeric: true });
    if (nameCmp !== 0) return nameCmp;
    const betaCmp = normalizeColBeta180(a.betaAngleDeg) - normalizeColBeta180(b.betaAngleDeg);
    if (betaCmp !== 0) return betaCmp;
    if (Math.abs(a.y - b.y) > GRID_TOL_M) return a.y - b.y;
    return a.x - b.x;
  });

  const formatColumnSheetRange = (slice: ColumnStackEntry[]): string => {
    const uniqIds = Array.from(new Set(slice.map((s) => s.stackId)));
    if (slice.length === 1) {
      return slice[0].gridTags && slice[0].gridTags.length > 1
        ? slice[0].stackId
        : `${slice[0].stackId} (${slice[0].gridTag})`;
    }
    if (uniqIds.length === slice.length) {
      return `${uniqIds[0]} ~ ${uniqIds[uniqIds.length - 1]}`;
    }
    if (uniqIds.length === 1) {
      return `${uniqIds[0]} (${slice.length} 處)`;
    }
    return `${uniqIds.join('・')} (${slice.length} 處)`;
  };

  const COLS_PER_SHEET = 5;
  const knownColStories = storiesTopDown
    .map((s) => s.name)
    .filter((sName) => allStacks.some((st) => Boolean(st.byStory[sName])));
  const extraColStories = Array.from(
    new Set(
      allStacks.flatMap((st) =>
        Object.keys(st.byStory).filter((sName) => !knownColStories.includes(sName))
      )
    )
  );
  const columnStories = [...knownColStories, ...extraColStories];

  const columnSheets: ColumnScheduleSheetItem[] = [];
  for (let i = 0, page = 1; i < allStacks.length; i += COLS_PER_SHEET, page++) {
    const slice = allStacks.slice(i, i + COLS_PER_SHEET);
    const firstStack = slice[0];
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
      rangeSummary: formatColumnSheetRange(slice),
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
