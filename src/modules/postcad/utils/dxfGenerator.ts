import {
  buildBeamCrossSectionSteelGeometry,
  buildColumnCrossSectionSteelGeometry,
  SectionPrimitive,
} from './stirrupHookGeometry';
import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  BeamZoneRebar,
  ColumnRebarDesignResult,
  compareBeamDesignsBySectionAndMember,
  computeBeamStirrupEndZoneCm,
  computeGirderCutoffPlan,
  ConcreteDesignParams,
  formatUniqueStrengthLabel,
  getColumnMidZoneStirrup,
  isTopRoofStory,
  RebarDesignResult,
} from './twConcreteCode';
import type { ColumnScheduleSheetItem, ColumnStackEntry } from './drawingCatalog';
import {
  formatStoryMemberLabel,
  stripStoryPrefixFromLabel,
} from './storyConvention';

/**
 * AutoCAD DXF R12 (AC1009) ASCII builder aligned with Taiwan RC05_V4.2_R1.dwg standards:
 * - C-MAIN (Color 3, Green): Concrete outlines & zigzag break lines
 * - C-6    (Color 6, Magenta): Longitudinal main rebars, 90°/135° hooks, lap bars, stirrups & crossties
 * - DIM    (Color 1, Red): Dimension lines, extension lines & solid triangular arrowheads
 * - C-4    (Color 4, Cyan): Section cut symbols (A/B/C) & detail title bubbles
 * - TEXT   (Color 2, Yellow): Annotations, engineering notes & outer sheet border
 * - C-TEXT (Color 3, Green): Secondary labels & inner border dividers
 * Units: centimeters (cm).
 */
class DxfBuilder {
  private entities: string[] = [];

  private addRaw(lines: Array<string | number>) {
    for (const item of lines) {
      this.entities.push(String(item));
    }
  }

  line(x1: number, y1: number, x2: number, y2: number, layer: string) {
    this.addRaw([
      0, 'LINE',
      8, layer,
      10, x1.toFixed(3),
      20, y1.toFixed(3),
      30, '0.0',
      11, x2.toFixed(3),
      21, y2.toFixed(3),
      31, '0.0',
    ]);
  }

  rect(x: number, y: number, w: number, h: number, layer: string) {
    this.line(x, y, x + w, y, layer);
    this.line(x + w, y, x + w, y + h, layer);
    this.line(x + w, y + h, x, y + h, layer);
    this.line(x, y + h, x, y, layer);
  }

  circle(cx: number, cy: number, r: number, layer: string) {
    this.addRaw([
      0, 'CIRCLE',
      8, layer,
      10, cx.toFixed(3),
      20, cy.toFixed(3),
      30, '0.0',
      40, r.toFixed(3),
    ]);
  }

  /** Circular arc (DXF R12 ARC, angles in degrees CCW from +X) */
  arc(cx: number, cy: number, r: number, startDeg: number, endDeg: number, layer: string) {
    this.addRaw([
      0, 'ARC',
      8, layer,
      10, cx.toFixed(3),
      20, cy.toFixed(3),
      30, '0.0',
      40, r.toFixed(3),
      50, startDeg.toFixed(2),
      51, endDeg.toFixed(2),
    ]);
  }

  /**
   * Smooth curved cutoff hook tangent to a horizontal rebar line at (xCut, yBar) in DXF Y-up space.
   * dirX: +1 curls rightward, -1 curls leftward; dirY: -1 curls downward (top bar), +1 curls upward (bottom bar).
   */
  curvedCutoffHook(
    xCut: number,
    yBar: number,
    dirX: 1 | -1,
    dirY: 1 | -1,
    radius = 14,
    sweepDeg = 50,
    layer = 'REBAR'
  ) {
    const cy = yBar + dirY * radius;
    if (dirY < 0) {
      // Top bar curving downward: tangent point (xCut, yBar) is at 90 deg
      const startDeg = dirX > 0 ? 90 - sweepDeg : 90;
      const endDeg = dirX > 0 ? 90 : 90 + sweepDeg;
      this.arc(xCut, cy, radius, startDeg, endDeg, layer);
    } else {
      // Bottom bar curving upward: tangent point (xCut, yBar) is at 270 deg
      const startDeg = dirX > 0 ? 270 : 270 - sweepDeg;
      const endDeg = dirX > 0 ? 270 + sweepDeg : 270;
      this.arc(xCut, cy, radius, startDeg, endDeg, layer);
    }
  }

  /** Filled triangle (AutoCAD SOLID) for RC05 dimension arrowheads */
  solidTriangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, layer: string) {
    this.addRaw([
      0, 'SOLID',
      8, layer,
      10, x1.toFixed(3),
      20, y1.toFixed(3),
      30, '0.0',
      11, x2.toFixed(3),
      21, y2.toFixed(3),
      31, '0.0',
      12, x3.toFixed(3),
      22, y3.toFixed(3),
      32, '0.0',
      13, x3.toFixed(3),
      23, y3.toFixed(3),
      33, '0.0',
    ]);
  }

  /** Filled convex quad (AutoCAD SOLID; accepts CCW vertices p1..p4 and maps to DXF 10,11,13,12 order) */
  solidQuad(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    x4: number,
    y4: number,
    layer: string
  ) {
    this.addRaw([
      0, 'SOLID',
      8, layer,
      10, x1.toFixed(3),
      20, y1.toFixed(3),
      30, '0.0',
      11, x2.toFixed(3),
      21, y2.toFixed(3),
      31, '0.0',
      12, x4.toFixed(3),
      22, y4.toFixed(3),
      32, '0.0',
      13, x3.toFixed(3),
      23, y3.toFixed(3),
      33, '0.0',
    ]);
  }

  /** Filled circular dot (DXF R12 universal solid: 3-quad regular octagon SOLID + outer CIRCLE) */
  solidCircle(cx: number, cy: number, r: number, layer: string) {
    if (r <= 0) return;
    const c = r * Math.cos(Math.PI / 8); // ~0.9239 r
    const s = r * Math.sin(Math.PI / 8); // ~0.3827 r
    // Bottom trapezoid, middle rectangle, top trapezoid (exact CCW regular octagon)
    this.solidQuad(cx - s, cy - c, cx + s, cy - c, cx + c, cy - s, cx - c, cy - s, layer);
    this.solidQuad(cx - c, cy - s, cx + c, cy - s, cx + c, cy + s, cx - c, cy + s, layer);
    this.solidQuad(cx - c, cy + s, cx + c, cy + s, cx + s, cy + c, cx - s, cy + c, layer);
    this.circle(cx, cy, r, layer);
  }

  /** Horizontal zigzag break-line (截斷符號) as in RC05 */
  breakLineH(x1: number, x2: number, y: number, layer: string, scale = 1) {
    const mid = (x1 + x2) / 2;
    const z = 4.8 * scale;
    const ext = 5.5 * scale;
    const halfZig = 2.2 * scale;
    this.line(x1 - ext, y, mid - ext, y, layer);
    this.line(mid - ext, y, mid - halfZig, y + z, layer);
    this.line(mid - halfZig, y + z, mid + halfZig, y - z, layer);
    this.line(mid + halfZig, y - z, mid + ext, y, layer);
    this.line(mid + ext, y, x2 + ext, y, layer);
  }

  /** Vertical zigzag break-line (截斷符號) as in RC05 */
  breakLineV(x: number, y1: number, y2: number, layer: string, scale = 1) {
    const mid = (y1 + y2) / 2;
    const z = 4.0 * scale;
    const ext = 4.5 * scale;
    const halfZig = 1.8 * scale;
    this.line(x, y1 - ext, x, mid - ext, layer);
    this.line(x, mid - ext, x - z, mid - halfZig, layer);
    this.line(x - z, mid - halfZig, x + z, mid + halfZig, layer);
    this.line(x + z, mid + halfZig, x, mid + ext, layer);
    this.line(x, mid + ext, x, y2 + ext, layer);
  }

  text(
    x: number,
    y: number,
    height: number,
    content: string,
    layer: string,
    align: boolean | 'left' | 'center' | 'right' = false,
    vMiddle = false,
    rotationDeg = 0
  ) {
    const safe = content.replace(/[\r\n]+/g, ' ');
    const mode = align === true ? 'center' : align === false ? 'left' : align;
    const hCode = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    const vCode = vMiddle ? 2 : 0;
    const rotPair: Array<string | number> =
      Math.abs(rotationDeg) > 0.01 ? [50, rotationDeg.toFixed(2)] : [];

    if (hCode !== 0 || vCode !== 0) {
      this.addRaw([
        0, 'TEXT',
        8, layer,
        7, 'STANDARD',
        10, x.toFixed(3),
        20, y.toFixed(3),
        30, '0.0',
        40, height.toFixed(2),
        41, '0.85',
        ...rotPair,
        1, safe,
        72, hCode,
        73, vCode,
        11, x.toFixed(3),
        21, y.toFixed(3),
        31, '0.0',
      ]);
    } else {
      this.addRaw([
        0, 'TEXT',
        8, layer,
        7, 'STANDARD',
        10, x.toFixed(3),
        20, y.toFixed(3),
        30, '0.0',
        40, height.toFixed(2),
        41, '0.85',
        ...rotPair,
        1, safe,
      ]);
    }
  }

  dimensionHorizontal(
    x1: number,
    x2: number,
    yBase: number,
    offset: number,
    label: string,
    dimScale = 1
  ) {
    const yDim = yBase + offset;
    const s = Math.max(0.75, dimScale);
    const dir = offset >= 0 ? 1 : -1;
    const gap = Math.min(Math.abs(offset) * 0.25, 2.5 * s);
    const over = 4.0 * s;
    const aLen = Math.min(Math.abs(x2 - x1) * 0.35, 6.5 * s);
    const aHalf = aLen * 0.33;
    const textH = 6.0 * s;

    this.line(x1, yBase + dir * gap, x1, yDim + dir * over, 'DIM');
    this.line(x2, yBase + dir * gap, x2, yDim + dir * over, 'DIM');
    this.line(x1, yDim, x2, yDim, 'DIM');
    // Solid triangular arrowheads (RC05 DIM style)
    this.solidTriangle(x1, yDim, x1 + aLen, yDim + aHalf, x1 + aLen, yDim - aHalf, 'DIM');
    this.solidTriangle(x2, yDim, x2 - aLen, yDim + aHalf, x2 - aLen, yDim - aHalf, 'DIM');
    const textY = offset >= 0 ? yDim + 3.2 * s : yDim - textH - 3.2 * s;
    this.text((x1 + x2) / 2, textY, textH, label, 'TEXT', 'center');
  }

  dimensionVertical(
    y1: number,
    y2: number,
    xBase: number,
    offset: number,
    label: string,
    dimScale = 1
  ) {
    const xDim = xBase + offset;
    const s = Math.max(0.75, dimScale);
    const dir = offset >= 0 ? 1 : -1;
    const gap = Math.min(Math.abs(offset) * 0.25, 2.5 * s);
    const over = 4.0 * s;
    const aLen = Math.min(Math.abs(y2 - y1) * 0.35, 6.5 * s);
    const aHalf = aLen * 0.33;
    const textH = 6.0 * s;

    this.line(xBase + dir * gap, y1, xDim + dir * over, y1, 'DIM');
    this.line(xBase + dir * gap, y2, xDim + dir * over, y2, 'DIM');
    this.line(xDim, y1, xDim, y2, 'DIM');
    this.solidTriangle(xDim, y1, xDim - aHalf, y1 + aLen, xDim + aHalf, y1 + aLen, 'DIM');
    this.solidTriangle(xDim, y2, xDim - aHalf, y2 - aLen, xDim + aHalf, y2 - aLen, 'DIM');
    const textX = xDim + dir * (4.0 * s);
    this.text(textX, (y1 + y2) / 2, textH, label, 'TEXT', offset >= 0 ? 'left' : 'right', true);
  }

  toDxfString(): string {
    // Exact RC05_V4.2_R1.dwg + Taiwan Beam Longitudinal CAD AutoCAD layer names & ACI colors
    const layers: Array<[string, number]> = [
      ['C-MAIN', 3], // Green - Section concrete outline & break lines
      ['C-6', 6], // Magenta - Section rebars, stirrups, hooks, crossties
      ['DIM', 1], // Red - Dimensions & arrowheads
      ['C-4', 4], // Cyan - Section cut symbols & callout bubbles
      ['TEXT', 2], // Yellow - Primary text, notes & outer border
      ['C-TEXT', 3], // Green - Subtitles & inner sheet dividers
      ['STL', 2], // Yellow - Sheet frame
      ['COL', 2], // Yellow - Elevation column outlines & zigzag break lines
      ['BEAM', 6], // Magenta - Elevation beam concrete top & bottom lines
      ['REBAR', 1], // Red - Elevation longitudinal main rebars & 90° hooks
      ['STIRRUP', 3], // Green - Stirrups, section dimensions & elevation stirrup callouts
      ['B-TITLE', 4], // Cyan - Elevation underlined beam titles & section callouts
      ['TABLE', 7], // White - Beam cross-section schedule table grid & row rules
    ];

    const out: Array<string | number> = [
      0, 'SECTION',
      2, 'HEADER',
      9, '$ACADVER',
      1, 'AC1009',
      9, '$INSUNITS',
      70, 5, // Centimeters
      9, '$TEXTSTYLE',
      7, 'STANDARD',
      9, '$TEXTSIZE',
      40, '6.0',
      9, '$DIMTXT',
      40, '6.0',
      9, '$DIMASZ',
      40, '6.5',
      9, '$LTSCALE',
      40, '10.0',
      0, 'ENDSEC',
      0, 'SECTION',
      2, 'TABLES',
      0, 'TABLE',
      2, 'STYLE',
      70, 1,
      0, 'STYLE',
      2, 'STANDARD',
      70, 0,
      40, '0.0',
      41, '0.85',
      50, '0.0',
      71, 0,
      42, '6.0',
      3, 'simplex.shx',
      4, '',
      0, 'ENDTAB',
      0, 'TABLE',
      2, 'LAYER',
      70, layers.length,
    ];

    for (const [name, color] of layers) {
      out.push(
        0, 'LAYER',
        2, name,
        70, 0,
        62, color,
        6, 'CONTINUOUS'
      );
    }

    out.push(
      0, 'ENDTAB',
      0, 'ENDSEC',
      0, 'SECTION',
      2, 'ENTITIES'
    );

    const headerPart = out.join('\r\n');
    const entityPart = this.entities.join('\r\n');
    return entityPart.length > 0
      ? `${headerPart}\r\n${entityPart}\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n`
      : `${headerPart}\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n`;
  }
}

function getDxfBeamSectionGeomCm(b: number, h: number) {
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

function drawSectionPrimitivesToDxf(
  dxf: DxfBuilder,
  primitives: SectionPrimitive[],
  ox: number,
  oy: number,
  layer: string
) {
  for (const p of primitives) {
    if (p.kind === 'line') {
      dxf.line(ox + p.x1, oy + p.y1, ox + p.x2, oy + p.y2, layer);
    } else if (p.r > 1e-4) {
      dxf.arc(ox + p.cx, oy + p.cy, p.r, p.startDeg, p.endDeg, layer);
    }
  }
}

function drawBeamSectionToDxf(
  dxf: DxfBuilder,
  ox: number,
  oy: number,
  b: number,
  h: number,
  cover: number,
  stirrupDb: number,
  zone: BeamZoneRebar,
  sectionTag: string,
  stirrupNote: string,
  stirrupLegs = 2,
  inConfinementZone = true
) {
  const g = getDxfBeamSectionGeomCm(b, h);
  const { slabH, slabExt, extGap, dimBotOff, dimRightOff, tickHalf, extOver, dimOver, dimFs } = g;

  // Magenta open-ended T-beam concrete outline with slab shoulders (1:1 true cm, matching MIDAS DShop)
  dxf.line(ox - slabExt, oy + h, ox + b + slabExt, oy + h, 'BEAM');
  dxf.line(ox - slabExt, oy + h - slabH, ox, oy + h - slabH, 'BEAM');
  dxf.line(ox, oy + h - slabH, ox, oy, 'BEAM');
  dxf.line(ox, oy, ox + b, oy, 'BEAM');
  dxf.line(ox + b, oy, ox + b, oy + h - slabH, 'BEAM');
  dxf.line(ox + b, oy + h - slabH, ox + b + slabExt, oy + h - slabH, 'BEAM');

  // Green two-piece seismic beam stirrup (U-stirrup dual 135° hooks + cap tie 135°/90°) & crossties
  const inset = Math.min(b * 0.22, h * 0.22, cover);
  const beamSteel = buildBeamCrossSectionSteelGeometry({
    b,
    h,
    cover,
    stirrupDb,
    zone,
    stirrupLegs,
    inConfinementZone,
  });
  drawSectionPrimitivesToDxf(dxf, beamSteel.uStirrup, ox, oy, 'STIRRUP');
  drawSectionPrimitivesToDxf(dxf, beamSteel.capTie, ox, oy, 'STIRRUP');
  drawSectionPrimitivesToDxf(dxf, beamSteel.crossties, ox, oy, 'STIRRUP');

  const dTop1 = zone.topBar.db;
  const dTop2 = (zone.topBar2 || zone.topBar).db;
  const dBot1 = zone.botBar.db;
  const dBot2 = (zone.botBar2 || zone.botBar).db;

  const rTop1 = (dTop1 / 2) * 1.05;
  const rTop2 = (dTop2 / 2) * 1.05;
  const rBot1 = (dBot1 / 2) * 1.05;
  const rBot2 = (dBot2 / 2) * 1.05;
  const seatPad = 0.3;

  const { barLayout } = beamSteel;
  const yTop1 = oy + barLayout.yTop1;
  const yTop2 = oy + barLayout.yTop2;
  const yBot1 = oy + barLayout.yBot1;
  const yBot2 = oy + barLayout.yBot2;

  // Solid filled red longitudinal main rebar dots (Top/Bottom & Layer-2 all vertically aligned with crossties)
  for (const cx of barLayout.top1Xs) dxf.solidCircle(ox + cx, yTop1, rTop1, 'REBAR');
  for (const cx of barLayout.top2Xs) dxf.solidCircle(ox + cx, yTop2, rTop2, 'REBAR');
  for (const cx of barLayout.bot1Xs) dxf.solidCircle(ox + cx, yBot1, rBot1, 'REBAR');
  for (const cx of barLayout.bot2Xs) dxf.solidCircle(ox + cx, yBot2, rBot2, 'REBAR');

  // Waist bars if h > 90cm
  if (h > 90) {
    const rw = 0.75;
    dxf.solidCircle(ox + inset + rw + seatPad, oy + h / 2, rw, 'REBAR');
    dxf.solidCircle(ox + b - inset - rw - seatPad, oy + h / 2, rw, 'REBAR');
  }

  // Green 45° architectural tick-slash width dimension (pure numeric b at bottom)
  const yDimBot = oy - dimBotOff;
  dxf.line(ox, oy - extGap, ox, yDimBot - extOver, 'STIRRUP');
  dxf.line(ox + b, oy - extGap, ox + b, yDimBot - extOver, 'STIRRUP');
  dxf.line(ox - dimOver, yDimBot, ox + b + dimOver, yDimBot, 'STIRRUP');
  dxf.line(ox - tickHalf, yDimBot - tickHalf, ox + tickHalf, yDimBot + tickHalf, 'STIRRUP');
  dxf.line(ox + b - tickHalf, yDimBot - tickHalf, ox + b + tickHalf, yDimBot + tickHalf, 'STIRRUP');
  dxf.text(ox + b / 2, yDimBot + 3.2, dimFs, String(b), 'STIRRUP', 'center');

  // Green 45° architectural tick-slash depth dimension (pure numeric h rotated 90° CCW on right)
  const xDimRightExt = ox + b + slabExt + extGap;
  const xDimRight = ox + b + slabExt + dimRightOff;
  dxf.line(xDimRightExt, oy, xDimRight + extOver, oy, 'STIRRUP');
  dxf.line(xDimRightExt, oy + h, xDimRight + extOver, oy + h, 'STIRRUP');
  dxf.line(xDimRight, oy - dimOver, xDimRight, oy + h + dimOver, 'STIRRUP');
  dxf.line(xDimRight - tickHalf, oy - tickHalf, xDimRight + tickHalf, oy + tickHalf, 'STIRRUP');
  dxf.line(xDimRight - tickHalf, oy + h - tickHalf, xDimRight + tickHalf, oy + h + tickHalf, 'STIRRUP');
  dxf.text(xDimRight - 3.6, oy + h / 2, dimFs, String(h), 'STIRRUP', 'center', false, 90);

  // Concise metric rebar & stirrup callouts below bottom dimension
  const topStr =
    zone.topLayers[1] > 0
      ? `${zone.topLayers[0]}-${zone.topBar.metricName}/${zone.topLayers[1]}-${(zone.topBar2 || zone.topBar).metricName}`
      : `${zone.topCount}-${zone.topBar.metricName}`;
  const botStr =
    zone.botLayers[1] > 0
      ? `${zone.botLayers[0]}-${zone.botBar.metricName}/${zone.botLayers[1]}-${(zone.botBar2 || zone.botBar).metricName}`
      : `${zone.botCount}-${zone.botBar.metricName}`;
  const visualCx = (ox - slabExt + xDimRight) / 2;
  dxf.text(visualCx, yDimBot - 13.0, 4.6, `TOP: ${topStr}  BOT: ${botStr}`, 'STIRRUP', 'center');
  dxf.text(visualCx, yDimBot - 22.0, 4.3, `${sectionTag}  ${stirrupNote}`, 'B-TITLE', 'center');
}

/**
 * Draw one continuous (or single-span) beam longitudinal elevation row in classic Taiwan AutoCAD style:
 * - COL (Yellow, ACI 2): Support columns with zigzag break lines (Roof stops flush at beam top)
 * - BEAM (Magenta, ACI 6): Beam concrete top & bottom horizontal outlines
 * - REBAR (Red, ACI 1): Longitudinal main bars (1-2 layers) with nested 90° downward hooks at exterior columns
 * - STIRRUP (Green, ACI 3): 4 vertical zone dividers + horizontal mid-depth line with dot markers & inline D-metric callouts + vertical main bar leader flags
 * - B-TITLE (Cyan, ACI 4): Underlined "{story} {label} ({b}x{h})" span titles
 */
function drawTaiwanBeamElevationRowToDxf(
  dxf: DxfBuilder,
  row: BeamElevationRowData,
  originX: number,
  beamBotBaseY: number,
  params?: ConcreteDesignParams,
  beamKind: 'girder' | 'secondary' = 'girder'
): { width: number; topY: number; bottomY: number } {
  const spans = row.spans;
  const nSpans = spans.length;
  const defaultColW = Math.max(50, Math.round(((spans[0]?.b || 40) * 1.25) / 5) * 5);

  const supports: boolean[] = Array.from({ length: nSpans + 1 }, (_, i) =>
    i === 0 || i === nSpans ? true : Boolean(row.jointSupports[i] ?? true)
  );
  const colWidths: number[] = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (!supports[i]) return 0;
    if (row.jointWidthsCm[i] && row.jointWidthsCm[i] > 0) return row.jointWidthsCm[i];
    if (i < nSpans && spans[i].leftColWidthCm && spans[i].leftColWidthCm! > 0) {
      return spans[i].leftColWidthCm!;
    }
    if (i > 0 && spans[i - 1].rightColWidthCm && spans[i - 1].rightColWidthCm! > 0) {
      return spans[i - 1].rightColWidthCm!;
    }
    return defaultColW;
  });

  const maxH = Math.max(...spans.map((s) => s.h), 45);
  const minH = Math.min(...spans.map((s) => s.h), maxH);
  const beamTopY = beamBotBaseY + maxH;
  const isSecondaryBeam = beamKind === 'secondary';
  const stubH = isSecondaryBeam
    ? Math.max(15, Math.round(maxH * 0.3))
    : Math.max(22, Math.round(maxH * 0.4));
  const totalSpanCm = spans.reduce((a, s) => a + Math.max(s.lengthCm, 50), 0);
  const totalW = totalSpanCm + colWidths.reduce((a, w) => a + w, 0);
  const textScale = Math.min(1.6, Math.max(0.95, totalW / 950));

  const rowLeftContinues = Boolean(row.leftContinues ?? spans[0]?.leftContinues);
  const rowRightContinues = Boolean(row.rightContinues ?? spans[nSpans - 1]?.rightContinues);
  const contStubCm = Math.max(
    16,
    Math.min(24, Math.round(Math.min(colWidths[0] || 60, colWidths[nSpans] || 60) * 0.32))
  );
  const leftContX = originX - contStubCm;

  const resolveDxfSlope = (idx: number, which: 'lower' | 'upper'): number => {
    if (!supports[idx]) return 0;
    const arr = which === 'lower' ? row.jointLowerSlopes : row.jointUpperSlopes;
    let raw = arr && arr[idx] !== undefined ? arr[idx] : 0;
    if (!raw && idx < nSpans) {
      raw =
        (which === 'lower'
          ? spans[idx].leftColLowerSlope
          : spans[idx].leftColUpperSlope) || 0;
    }
    if (!raw && idx > 0) {
      raw =
        (which === 'lower'
          ? spans[idx - 1].rightColLowerSlope
          : spans[idx - 1].rightColUpperSlope) || 0;
    }
    if (!raw || Math.abs(raw) < 0.015) return 0;
    const maxSafe = Math.min(1.2, ((colWidths[idx] || defaultColW) * 0.85) / Math.max(maxH, 30));
    return Math.max(-maxSafe, Math.min(maxSafe, raw));
  };
  const lowerSlopes: number[] = Array.from({ length: nSpans + 1 }, (_, i) =>
    resolveDxfSlope(i, 'lower')
  );
  const upperSlopes: number[] = Array.from({ length: nSpans + 1 }, (_, i) =>
    resolveDxfSlope(i, 'upper')
  );

  const jointXs: number[] = [];
  const jointTopL: number[] = [];
  const jointTopR: number[] = [];
  const jointBotYs: number[] = [];
  const spanStarts: number[] = [];
  let cursorX = originX;

  for (let i = 0; i < nSpans; i++) {
    jointXs.push(cursorX);
    const cw = colWidths[i];
    const leftH = i > 0 ? spans[i - 1].h : spans[0].h;
    const rightH = spans[i].h;
    const jointH = Math.max(leftH, rightH);
    const jointBotY = beamTopY - jointH;
    const sLo = lowerSlopes[i];
    const sUp = upperSlopes[i];
    const topL = cursorX - jointH * sLo;
    const topR = cursorX + cw - jointH * sLo;
    jointTopL.push(topL);
    jointTopR.push(topR);
    jointBotYs.push(jointBotY);

    if (supports[i] && cw > 0) {
      if (isSecondaryBeam) {
        // Secondary beam (小梁): hanging flat-bottom girder support below beam soffit (flush top, no zigzag)
        const girderBotY = jointBotY - stubH;
        dxf.line(cursorX, jointBotY, cursorX, girderBotY, 'COL');
        dxf.line(cursorX + cw, jointBotY, cursorX + cw, girderBotY, 'COL');
        dxf.line(cursorX, girderBotY, cursorX + cw, girderBotY, 'COL');
        if (i === 0 && !rowLeftContinues) {
          dxf.line(cursorX, jointBotY, cursorX, beamTopY, 'COL');
        }
        if (i > 0 && leftH < jointH) {
          dxf.line(cursorX, jointBotY, cursorX, beamTopY - leftH, 'COL');
        }
        if (rightH < jointH) {
          dxf.line(cursorX + cw, jointBotY, cursorX + cw, beamTopY - rightH, 'COL');
        }
      } else {
        const upperY = beamTopY + stubH;
        const lowerY = jointBotY - stubH;
        const loStubL = cursorX + stubH * sLo;
        const loStubR = cursorX + cw + stubH * sLo;
        const upStubL = topL + stubH * sUp;
        const upStubR = topR + stubH * sUp;

        // Upper column stub (omitted on Roof / top story; slanted when upper column leans)
        if (!row.isTopStory) {
          dxf.line(topL, beamTopY, upStubL, upperY, 'COL');
          dxf.line(topR, beamTopY, upStubR, upperY, 'COL');
          dxf.breakLineH(upStubL, upStubR, upperY, 'COL', textScale * 0.85);
        }
        // Lower column stub (slanted when lower column leans)
        dxf.line(cursorX, jointBotY, loStubL, lowerY, 'COL');
        dxf.line(cursorX + cw, jointBotY, loStubR, lowerY, 'COL');
        dxf.breakLineH(loStubL, loStubR, lowerY, 'COL', textScale * 0.85);
        // Outer exterior left face continuous ONLY when beam does not continue past left column
        if (i === 0 && !rowLeftContinues) {
          dxf.line(cursorX, jointBotY, topL, beamTopY, 'COL');
        }
        // Close stepped interior column face when adjacent span soffits have different depths
        if (i > 0 && leftH < jointH) {
          dxf.line(cursorX, jointBotY, cursorX, beamTopY - leftH, 'COL');
        }
        if (rightH < jointH) {
          dxf.line(cursorX + cw, jointBotY, cursorX + cw, beamTopY - rightH, 'COL');
        }
      }
      cursorX += cw;
    }

    spanStarts.push(cursorX);
    cursorX += Math.max(spans[i].lengthCm, 50);
  }

  // Right-most column (closed yellow face for exterior column; open across beam depth when continuing)
  jointXs.push(cursorX);
  const rightColW = colWidths[nSpans];
  const lastH = spans[nSpans - 1].h;
  const lastBotY = beamTopY - lastH;
  const sLoR = lowerSlopes[nSpans];
  const sUpR = upperSlopes[nSpans];
  const rightTopL = cursorX - lastH * sLoR;
  const rightTopR = cursorX + rightColW - lastH * sLoR;
  jointTopL.push(rightTopL);
  jointTopR.push(rightTopR);
  jointBotYs.push(lastBotY);

  if (isSecondaryBeam) {
    const girderBotY = lastBotY - stubH;
    dxf.line(cursorX, lastBotY, cursorX, girderBotY, 'COL');
    dxf.line(cursorX + rightColW, lastBotY, cursorX + rightColW, girderBotY, 'COL');
    dxf.line(cursorX, girderBotY, cursorX + rightColW, girderBotY, 'COL');
    if (!rowRightContinues) {
      dxf.line(cursorX + rightColW, lastBotY, cursorX + rightColW, beamTopY, 'COL');
    }
  } else {
    if (!row.isTopStory) {
      const upStubL = rightTopL + stubH * sUpR;
      const upStubR = rightTopR + stubH * sUpR;
      dxf.line(rightTopL, beamTopY, upStubL, beamTopY + stubH, 'COL');
      dxf.line(rightTopR, beamTopY, upStubR, beamTopY + stubH, 'COL');
      dxf.breakLineH(upStubL, upStubR, beamTopY + stubH, 'COL', textScale * 0.85);
    }
    const loStubRL = cursorX + stubH * sLoR;
    const loStubRR = cursorX + rightColW + stubH * sLoR;
    dxf.line(cursorX, lastBotY, loStubRL, lastBotY - stubH, 'COL');
    dxf.line(cursorX + rightColW, lastBotY, loStubRR, lastBotY - stubH, 'COL');
    dxf.breakLineH(loStubRL, loStubRR, lastBotY - stubH, 'COL', textScale * 0.85);
    if (!rowRightContinues) {
      dxf.line(cursorX + rightColW, lastBotY, rightTopR, beamTopY, 'COL');
    }
  }

  const endTotalX = cursorX + rightColW;
  const rightContX = endTotalX + contStubCm;

  // Magenta beam top & bottom concrete outlines + vertical zigzag break lines at continuing supports
  if (row.isTopStory || isSecondaryBeam) {
    dxf.line(
      rowLeftContinues ? leftContX : isSecondaryBeam ? originX : jointTopL[0],
      beamTopY,
      rowRightContinues ? rightContX : isSecondaryBeam ? endTotalX : rightTopR,
      beamTopY,
      'BEAM'
    );
  } else {
    for (let i = 0; i < nSpans; i++) {
      const spLen = Math.max(spans[i].lengthCm, 50);
      const lTopX = supports[i] ? jointTopR[i] : spanStarts[i];
      const rTopX = supports[i + 1] ? jointTopL[i + 1] : spanStarts[i] + spLen;
      dxf.line(lTopX, beamTopY, rTopX, beamTopY, 'BEAM');
    }
    if (rowLeftContinues) {
      dxf.line(leftContX, beamTopY, jointTopL[0], beamTopY, 'BEAM');
    }
    if (rowRightContinues) {
      dxf.line(rightTopR, beamTopY, rightContX, beamTopY, 'BEAM');
    }
  }
  for (let i = 0; i < nSpans; i++) {
    const spLen = Math.max(spans[i].lengthCm, 50);
    const spBotY = beamTopY - spans[i].h;
    dxf.line(spanStarts[i], spBotY, spanStarts[i] + spLen, spBotY, 'BEAM');
  }
  if (rowLeftContinues) {
    const firstBotY = beamTopY - spans[0].h;
    dxf.line(leftContX, firstBotY, originX, firstBotY, 'BEAM');
    dxf.breakLineV(leftContX, firstBotY, beamTopY, 'BEAM', textScale * 0.85);
  }
  if (rowRightContinues) {
    dxf.line(endTotalX, lastBotY, rightContX, lastBotY, 'BEAM');
    dxf.breakLineV(rightContX, lastBotY, beamTopY, 'BEAM', textScale * 0.85);
  }

  // Red longitudinal main bars + slanted/90° hooks / continuing extensions + curved cutoff hooks + physical Layer-2 bars
  const barCover = Math.max(5, Math.min(8, minH * 0.12));
  const layerGap = Math.max(4, Math.min(6, minH * 0.09));
  const yTop1 = beamTopY - barCover;
  const yTop2 = yTop1 - layerGap;
  const yBot1 = beamTopY - minH + barCover;
  const yBot2 = yBot1 + layerGap;

  const leftColW = colWidths[0];
  const sL = isSecondaryBeam ? 0 : lowerSlopes[0];
  const sR = isSecondaryBeam ? 0 : lowerSlopes[nSpans];
  const lenL = Math.hypot(sL, 1);
  const lenR = Math.hypot(sR, 1);
  const firstJointBotY = jointBotYs[0];
  const lastJointBotY = jointBotYs[nSpans];
  const colLeftOuterX = (y: number) => originX + (firstJointBotY - y) * sL;
  const colRightOuterX = (y: number) => endTotalX + (lastJointBotY - y) * sR;

  // Stagger top & bottom 90° hooks horizontally so they never align in a single vertical line
  const baseInsetL = Math.max(5, Math.min(9, leftColW * 0.16));
  const baseInsetR = Math.max(5, Math.min(9, rightColW * 0.16));
  const staggerL = Math.max(2.8, Math.min(4.0, leftColW * 0.08));
  const staggerR = Math.max(2.8, Math.min(4.0, rightColW * 0.08));
  const layerStepL = Math.max(4.8, Math.min(6.5, leftColW * 0.13));
  const layerStepR = Math.max(4.8, Math.min(6.5, rightColW * 0.13));
  const topInsetL1 = Math.abs(sL) > 0.01 ? baseInsetL + 3.5 : baseInsetL;
  const topInsetL2 = topInsetL1 + layerStepL;
  const botInsetL1 = topInsetL1 + staggerL;
  const botInsetL2 = botInsetL1 + layerStepL;
  const topInsetR1 = Math.abs(sR) > 0.01 ? baseInsetR + 3.5 : baseInsetR;
  const topInsetR2 = topInsetR1 + layerStepR;
  const botInsetR1 = topInsetR1 + staggerR;
  const botInsetR2 = botInsetR1 + layerStepR;

  const hookDrop1 = Math.min(minH * 0.46, 25);
  const hookDrop2 = Math.max(12, hookDrop1 - 4);
  const botHookRise1 = Math.min(minH * 0.44, 23);
  const botHookRise2 = Math.max(11, botHookRise1 - 4);

  const drawLeftTopHook = (yBar: number, inset: number, dropY: number): number => {
    const cx = colLeftOuterX(yBar) + inset * lenL;
    dxf.line(cx + dropY * sL, yBar - dropY, cx, yBar, 'REBAR');
    return cx;
  };
  const drawRightTopHook = (yBar: number, inset: number, dropY: number): number => {
    const cx = colRightOuterX(yBar) - inset * lenR;
    dxf.line(cx, yBar, cx + dropY * sR, yBar - dropY, 'REBAR');
    return cx;
  };
  const drawLeftBotHook = (yBar: number, inset: number, riseY: number): number => {
    const cx = colLeftOuterX(yBar) + inset * lenL;
    dxf.line(cx - riseY * sL, yBar + riseY, cx, yBar, 'REBAR');
    return cx;
  };
  const drawRightBotHook = (yBar: number, inset: number, riseY: number): number => {
    const cx = colRightOuterX(yBar) - inset * lenR;
    dxf.line(cx, yBar, cx - riseY * sR, yBar + riseY, 'REBAR');
    return cx;
  };

  const cutoffPlans = computeGirderCutoffPlan(
    spans,
    supports,
    params,
    {
      leftContinues: rowLeftContinues,
      rightContinues: rowRightContinues,
    },
    beamKind
  );
  const allTopL2 = cutoffPlans.every((p) => p.leftHasTopL2 && p.midHasTopLayer2 && p.rightHasTopL2);
  const allBotL2 = cutoffPlans.every((p) => p.leftHasBotL2 && p.midHasBotLayer2 && p.rightHasBotL2);

  // Top Layer 1 continuous (parallel slanted/90° downward hooks at exterior ends; straight when continuing)
  const topL1Start = rowLeftContinues ? leftContX : drawLeftTopHook(yTop1, topInsetL1, hookDrop1);
  const topL1End = rowRightContinues ? rightContX : drawRightTopHook(yTop1, topInsetR1, hookDrop1);
  dxf.line(topL1Start, yTop1, topL1End, yTop1, 'REBAR');

  // Curved downward cutoff hooks on Top Layer 1 (yTop1)
  for (let i = 0; i < nSpans; i++) {
    const plan = cutoffPlans[i];
    const sp = spans[i];
    if (plan.hasLeftTopL1Hook) {
      const cutX = spanStarts[i] + Math.min(plan.topLeftCutCm, sp.lengthCm * 0.44);
      dxf.curvedCutoffHook(cutX, yTop1, 1, -1, 14, 50, 'REBAR');
    }
    if (plan.hasRightTopL1Hook) {
      const cutX = spanStarts[i] + sp.lengthCm - Math.min(plan.topRightCutCm, sp.lengthCm * 0.44);
      dxf.curvedCutoffHook(cutX, yTop1, -1, -1, 14, 50, 'REBAR');
    }
  }

  // Physical Top Layer 2 bars (drawn ONLY in zones where layers[1] > 0)
  if (allTopL2) {
    const xL = rowLeftContinues ? leftContX : drawLeftTopHook(yTop2, topInsetL2, hookDrop2);
    const xR = rowRightContinues ? rightContX : drawRightTopHook(yTop2, topInsetR2, hookDrop2);
    dxf.line(xL, yTop2, xR, yTop2, 'REBAR');
  } else {
    for (let i = 0; i < nSpans; i++) {
      const plan = cutoffPlans[i];
      const spanContL2 =
        plan.midHasTopLayer2 ||
        (plan.topEndMergedAcrossSpan && (plan.leftHasTopL2 || plan.rightHasTopL2));
      if (!spanContL2) continue;
      const xL =
        i === 0
          ? rowLeftContinues
            ? leftContX
            : drawLeftTopHook(yTop2, topInsetL2, hookDrop2)
          : spanStarts[i];
      const xR =
        i === nSpans - 1
          ? rowRightContinues
            ? rightContX
            : drawRightTopHook(yTop2, topInsetR2, hookDrop2)
          : spanStarts[i] + spans[i].lengthCm;
      dxf.line(xL, yTop2, xR, yTop2, 'REBAR');
    }

    const firstPlan = cutoffPlans[0];
    if (!firstPlan.midHasTopLayer2 && !firstPlan.topEndMergedAcrossSpan && firstPlan.leftHasTopL2) {
      const cutX = firstPlan.hasLeftTopCut
        ? spanStarts[0] + Math.min(firstPlan.topLeftCutCm, spans[0].lengthCm * 0.44)
        : spanStarts[0] + spans[0].lengthCm;
      const xL = rowLeftContinues ? leftContX : drawLeftTopHook(yTop2, topInsetL2, hookDrop2);
      dxf.line(xL, yTop2, cutX, yTop2, 'REBAR');
    }

    const lastSp = spans[nSpans - 1];
    const lastPlan = cutoffPlans[nSpans - 1];
    if (!lastPlan.midHasTopLayer2 && !lastPlan.topEndMergedAcrossSpan && lastPlan.rightHasTopL2) {
      const cutX = lastPlan.hasRightTopCut
        ? spanStarts[nSpans - 1] +
          lastSp.lengthCm -
          Math.min(lastPlan.topRightCutCm, lastSp.lengthCm * 0.44)
        : spanStarts[nSpans - 1];
      const xR = rowRightContinues ? rightContX : drawRightTopHook(yTop2, topInsetR2, hookDrop2);
      dxf.line(cutX, yTop2, xR, yTop2, 'REBAR');
    }

    for (let i = 0; i < nSpans - 1; i++) {
      if (!supports[i + 1]) continue;
      const pL = cutoffPlans[i];
      const pR = cutoffPlans[i + 1];
      const needL = !pL.midHasTopLayer2 && !pL.topEndMergedAcrossSpan && pL.rightHasTopL2;
      const needR = !pR.midHasTopLayer2 && !pR.topEndMergedAcrossSpan && pR.leftHasTopL2;
      if (!needL && !needR) continue;

      const colLeftX = spanStarts[i] + spans[i].lengthCm;
      const colRightX = spanStarts[i + 1];
      const colInset = Math.max(5, Math.min(9, colWidths[i + 1] * 0.18));

      if (needL && needR) {
        const xL = pL.hasRightTopCut
          ? colLeftX - Math.min(pL.topRightCutCm, spans[i].lengthCm * 0.44)
          : colLeftX;
        const xR = pR.hasLeftTopCut
          ? colRightX + Math.min(pR.topLeftCutCm, spans[i + 1].lengthCm * 0.44)
          : colRightX;
        dxf.line(xL, yTop2, xR, yTop2, 'REBAR');
      } else if (needL) {
        const xL = pL.hasRightTopCut
          ? colLeftX - Math.min(pL.topRightCutCm, spans[i].lengthCm * 0.44)
          : colLeftX;
        const xAnchor = colRightX - colInset;
        dxf.line(xL, yTop2, xAnchor, yTop2, 'REBAR');
        dxf.line(xAnchor, yTop2, xAnchor, yTop2 - hookDrop2 * 0.75, 'REBAR');
      } else {
        const xAnchor = colLeftX + colInset;
        const xR = pR.hasLeftTopCut
          ? colRightX + Math.min(pR.topLeftCutCm, spans[i + 1].lengthCm * 0.44)
          : colRightX;
        dxf.line(xAnchor, yTop2 - hookDrop2 * 0.75, xAnchor, yTop2, 'REBAR');
        dxf.line(xAnchor, yTop2, xR, yTop2, 'REBAR');
      }
    }
  }

  // Green top & bottom bar cutoff distance dimensions (MIDAS DShop / RC05)
  const anyBotCutDim = cutoffPlans.some(
    (p) => p.hasLeftBotMidCut || p.hasRightBotMidCut || p.hasLeftBotEndCut || p.hasRightBotEndCut
  );
  for (let i = 0; i < nSpans; i++) {
    const plan = cutoffPlans[i];
    const sp = spans[i];
    const spBotY = beamTopY - sp.h;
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
    const yTopDim = beamTopY + (maxTopRows >= 2 ? 46 : 34) * textScale;
    const cutTick = 3.0 * textScale;
    const cutExtOver = 2.6 * textScale;
    const cutDimOver = 2.4 * textScale;
    const drawTopCutDim = (xa: number, xb: number, valCm: number) => {
      dxf.line(xa, yTopDim - 11 * textScale, xa, yTopDim + cutExtOver, 'STIRRUP');
      dxf.line(xb, yTopDim - 11 * textScale, xb, yTopDim + cutExtOver, 'STIRRUP');
      dxf.line(xa - cutDimOver, yTopDim, xb + cutDimOver, yTopDim, 'STIRRUP');
      dxf.line(xa - cutTick, yTopDim - cutTick, xa + cutTick, yTopDim + cutTick, 'STIRRUP');
      dxf.line(xb - cutTick, yTopDim - cutTick, xb + cutTick, yTopDim + cutTick, 'STIRRUP');
      dxf.text((xa + xb) / 2, yTopDim + 4 * textScale, 8.2 * textScale, String(valCm), 'STIRRUP', 'center');
    };
    const yBotDim = spBotY - (maxBotRows >= 2 ? 48 : 36) * textScale;
    const drawBotCutDim = (xa: number, xb: number, valCm: number) => {
      dxf.line(xa, yBotDim + 12 * textScale, xa, yBotDim - cutExtOver, 'STIRRUP');
      dxf.line(xb, yBotDim + 12 * textScale, xb, yBotDim - cutExtOver, 'STIRRUP');
      dxf.line(xa - cutDimOver, yBotDim, xb + cutDimOver, yBotDim, 'STIRRUP');
      dxf.line(xa - cutTick, yBotDim - cutTick, xa + cutTick, yBotDim + cutTick, 'STIRRUP');
      dxf.line(xb - cutTick, yBotDim - cutTick, xb + cutTick, yBotDim + cutTick, 'STIRRUP');
      dxf.text((xa + xb) / 2, yBotDim + 4 * textScale, 8.2 * textScale, String(valCm), 'STIRRUP', 'center');
    };

    if (plan.hasLeftTopCut) {
      drawTopCutDim(
        spanStarts[i],
        spanStarts[i] + Math.min(plan.topLeftCutCm, sp.lengthCm * 0.44),
        plan.topLeftCutCm
      );
    }
    if (plan.hasRightTopCut) {
      drawTopCutDim(
        spanStarts[i] + sp.lengthCm - Math.min(plan.topRightCutCm, sp.lengthCm * 0.44),
        spanStarts[i] + sp.lengthCm,
        plan.topRightCutCm
      );
    }
    if (plan.hasLeftBotMidCut) {
      drawBotCutDim(
        spanStarts[i],
        spanStarts[i] + plan.botMidLeftCutFromColCm,
        plan.botMidLeftCutFromColCm
      );
    }
    if (plan.hasRightBotMidCut) {
      drawBotCutDim(
        spanStarts[i] + sp.lengthCm - plan.botMidRightCutFromColCm,
        spanStarts[i] + sp.lengthCm,
        plan.botMidRightCutFromColCm
      );
    }
    if (plan.hasLeftBotEndCut) {
      drawBotCutDim(
        spanStarts[i],
        spanStarts[i] + Math.min(plan.botEndLeftCutCm, sp.lengthCm * 0.44),
        plan.botEndLeftCutCm
      );
    }
    if (plan.hasRightBotEndCut) {
      drawBotCutDim(
        spanStarts[i] + sp.lengthCm - Math.min(plan.botEndRightCutCm, sp.lengthCm * 0.44),
        spanStarts[i] + sp.lengthCm,
        plan.botEndRightCutCm
      );
    }
  }

  // Helpers: interior column 90° upward anchorage hooks when adjacent spans have different depths.
  const drawIntBotHookLeftStart = (
    colIdx: number,
    yBar: number,
    rise: number,
    layerIndex: 0 | 1
  ): number => {
    const cw = colWidths[colIdx];
    const intRise = rise * 0.82;
    if (cw > 0) {
      const topColInset = Math.max(5, Math.min(9, cw * 0.18));
      const stagger = Math.max(2.8, Math.min(4.0, cw * 0.08));
      const baseInset = Math.max(topColInset + stagger, Math.min(12, cw * 0.25));
      const extraInset = layerIndex === 1 ? Math.max(4.5, Math.min(6.5, cw * 0.12)) : 0;
      const colInset = Math.min(cw * 0.38, baseInset + extraInset);
      const xAnchorStart = jointXs[colIdx] + colInset;
      dxf.line(xAnchorStart, yBar + intRise, xAnchorStart, yBar, 'REBAR');
      return xAnchorStart;
    }
    const stepX = spanStarts[colIdx];
    dxf.line(stepX, yBar + intRise, stepX, yBar, 'REBAR');
    return stepX;
  };

  const drawIntBotHookRightEnd = (
    colIdx: number,
    yBar: number,
    rise: number,
    layerIndex: 0 | 1
  ): number => {
    const cw = colWidths[colIdx];
    const intRise = rise * 0.82;
    if (cw > 0) {
      const topColInset = Math.max(5, Math.min(9, cw * 0.18));
      const stagger = Math.max(2.8, Math.min(4.0, cw * 0.08));
      const baseInset = Math.max(topColInset + stagger, Math.min(12, cw * 0.25));
      const extraInset = layerIndex === 1 ? Math.max(4.5, Math.min(6.5, cw * 0.12)) : 0;
      const colInset = Math.min(cw * 0.38, baseInset + extraInset);
      const xAnchorEnd = jointXs[colIdx] + cw - colInset;
      dxf.line(xAnchorEnd, yBar, xAnchorEnd, yBar + intRise, 'REBAR');
      return xAnchorEnd;
    }
    const stepX = spanStarts[colIdx - 1] + Math.max(spans[colIdx - 1].lengthCm, 50);
    dxf.line(stepX, yBar, stepX, yBar + intRise, 'REBAR');
    return stepX;
  };

  // Helper: draw continuous bottom rebar following each span's true soffit elevation (sp.h).
  // When adjacent spans have different depths, BOTH spans' bottom bars anchor independently inside the
  // interior column with 90° upward standard hooks (at opposite faces of the column core).
  const drawSteppedBottomRebar = (
    getY: (spanIdx: number) => number,
    insetL: number,
    insetR: number,
    riseL: number,
    riseR: number,
    layerIndex: 0 | 1
  ) => {
    let curX = rowLeftContinues ? leftContX : drawLeftBotHook(getY(0), insetL, riseL);
    let curY = getY(0);
    for (let i = 0; i < nSpans; i++) {
      if (i < nSpans - 1) {
        const nextY = getY(i + 1);
        if (Math.abs(nextY - curY) > 0.01) {
          // Left span bottom bar anchors near far-right of interior column with 90° upward hook
          const xAnchorEnd = drawIntBotHookRightEnd(i + 1, curY, riseL, layerIndex);
          dxf.line(curX, curY, xAnchorEnd, curY, 'REBAR');
          // Right span bottom bar anchors near far-left of interior column with 90° upward hook
          curX = drawIntBotHookLeftStart(i + 1, nextY, riseR, layerIndex);
          curY = nextY;
        }
      } else {
        const endX = rowRightContinues ? rightContX : drawRightBotHook(curY, insetR, riseR);
        dxf.line(curX, curY, endX, curY, 'REBAR');
      }
    }
  };

  // Bottom Layer 1 continuous (follows each span's true soffit + barCover; 90° upward hooks at depth steps)
  drawSteppedBottomRebar(
    (idx) => beamTopY - spans[idx].h + barCover,
    botInsetL1,
    botInsetR1,
    botHookRise1,
    botHookRise1,
    0
  );

  // Curved upward cutoff hooks on Bottom Layer 1 (exact spYBot1)
  for (let i = 0; i < nSpans; i++) {
    const plan = cutoffPlans[i];
    const sp = spans[i];
    const spYBot1 = beamTopY - sp.h + barCover;
    if (plan.hasLeftBotEndL1Hook) {
      const cutX = spanStarts[i] + Math.min(plan.botEndLeftCutCm, sp.lengthCm * 0.46);
      dxf.curvedCutoffHook(cutX, spYBot1, 1, 1, 14, 50, 'REBAR');
    }
    if (plan.hasRightBotEndL1Hook) {
      const cutX = spanStarts[i] + sp.lengthCm - Math.min(plan.botEndRightCutCm, sp.lengthCm * 0.46);
      dxf.curvedCutoffHook(cutX, spYBot1, -1, 1, 14, 50, 'REBAR');
    }
    if (plan.hasLeftBotMidL1Hook) {
      const cutX = spanStarts[i] + plan.botMidLeftCutFromColCm;
      dxf.curvedCutoffHook(cutX, spYBot1, -1, 1, 14, 50, 'REBAR');
    }
    if (plan.hasRightBotMidL1Hook) {
      const cutX = spanStarts[i] + sp.lengthCm - plan.botMidRightCutFromColCm;
      dxf.curvedCutoffHook(cutX, spYBot1, 1, 1, 14, 50, 'REBAR');
    }
  }

  // Physical Bottom Layer 2 bars (drawn ONLY in zones where botLayers[1] > 0)
  if (allBotL2) {
    drawSteppedBottomRebar(
      (idx) => beamTopY - spans[idx].h + barCover + layerGap,
      botInsetL2,
      botInsetR2,
      botHookRise2,
      botHookRise2,
      1
    );
  } else {
    for (let i = 0; i < nSpans; i++) {
      const sp = spans[i];
      const plan = cutoffPlans[i];
      const spYBot1 = beamTopY - sp.h + barCover;
      const spYBot2 = spYBot1 + layerGap;
      const leftDepthStep = i > 0 && Math.abs(sp.h - spans[i - 1].h) > 0.01;
      const rightDepthStep = i < nSpans - 1 && Math.abs(sp.h - spans[i + 1].h) > 0.01;
      const spanFullBotL2 =
        (plan.leftHasBotL2 && plan.midHasBotLayer2 && plan.rightHasBotL2) ||
        (plan.botEndMergedAcrossSpan && (plan.leftHasBotL2 || plan.rightHasBotL2));

      if (spanFullBotL2) {
        const xL =
          i === 0
            ? rowLeftContinues
              ? leftContX
              : drawLeftBotHook(spYBot2, botInsetL2, botHookRise2)
            : leftDepthStep
              ? drawIntBotHookLeftStart(i, spYBot2, botHookRise2, 1)
              : spanStarts[i];
        const xR =
          i === nSpans - 1
            ? rowRightContinues
              ? rightContX
              : drawRightBotHook(spYBot2, botInsetR2, botHookRise2)
            : rightDepthStep
              ? drawIntBotHookRightEnd(i + 1, spYBot2, botHookRise2, 1)
              : spanStarts[i] + sp.lengthCm;
        dxf.line(xL, spYBot2, xR, spYBot2, 'REBAR');
      } else {
        if (plan.midHasBotLayer2) {
          const cutL = !plan.leftHasBotL2 && plan.hasLeftBotMidCut;
          const cutR = !plan.rightHasBotL2 && plan.hasRightBotMidCut;
          const hookL = !plan.hasLeftBotMidCut && plan.leftHasBotL2 && i === 0 && !rowLeftContinues;
          const hookR = !plan.hasRightBotMidCut && plan.rightHasBotL2 && i === nSpans - 1 && !rowRightContinues;
          const xStart = hookL
            ? drawLeftBotHook(spYBot2, botInsetL2, botHookRise2)
            : cutL
              ? spanStarts[i] + plan.botMidLeftCutFromColCm
              : leftDepthStep
                ? drawIntBotHookLeftStart(i, spYBot2, botHookRise2, 1)
                : i === 0
                  ? rowLeftContinues
                    ? leftContX
                    : colLeftOuterX(spYBot2) + botInsetL2 * lenL
                  : spanStarts[i];
          const xEnd = hookR
            ? drawRightBotHook(spYBot2, botInsetR2, botHookRise2)
            : cutR
              ? spanStarts[i] + sp.lengthCm - plan.botMidRightCutFromColCm
              : rightDepthStep
                ? drawIntBotHookRightEnd(i + 1, spYBot2, botHookRise2, 1)
                : i === nSpans - 1
                  ? rowRightContinues
                    ? rightContX
                    : colRightOuterX(spYBot2) - botInsetR2 * lenR
                  : spanStarts[i] + sp.lengthCm;
          dxf.line(xStart, spYBot2, xEnd, spYBot2, 'REBAR');
        }
        if (plan.leftHasBotL2 && !plan.midHasBotLayer2) {
          const cutX = plan.hasLeftBotEndCut
            ? spanStarts[i] + Math.min(plan.botEndLeftCutCm, sp.lengthCm * 0.44)
            : spanStarts[i] + sp.lengthCm;
          const xStart =
            i === 0
              ? rowLeftContinues
                ? leftContX
                : drawLeftBotHook(spYBot2, botInsetL2, botHookRise2)
              : leftDepthStep
                ? drawIntBotHookLeftStart(i, spYBot2, botHookRise2, 1)
                : spanStarts[i] - Math.min(colWidths[i] * 0.5, 20);
          dxf.line(xStart, spYBot2, cutX, spYBot2, 'REBAR');
        }
        if (plan.rightHasBotL2 && !plan.midHasBotLayer2) {
          const cutX = plan.hasRightBotEndCut
            ? spanStarts[i] + sp.lengthCm - Math.min(plan.botEndRightCutCm, sp.lengthCm * 0.44)
            : spanStarts[i];
          const xEnd =
            i === nSpans - 1
              ? rowRightContinues
                ? rightContX
                : drawRightBotHook(spYBot2, botInsetR2, botHookRise2)
              : rightDepthStep
                ? drawIntBotHookRightEnd(i + 1, spYBot2, botHookRise2, 1)
                : spanStarts[i] + sp.lengthCm + Math.min(colWidths[i + 1] * 0.5, 20);
          dxf.line(cutX, spYBot2, xEnd, spYBot2, 'REBAR');
        }
      }
    }
  }

  // Green 3-zone stirrup dividers, inline dot-ended D-metric callouts, bar leader flags, & Cyan underlined titles
  const drawLeaderFlag = (
    fx: number,
    barYs: number[],
    labels: string[],
    dir: 'up' | 'down',
    edgeY: number,
    align: 'right' | 'left' = 'right'
  ) => {
    const fH = 8.5 * textScale;
    const step = fH * 1.45;
    const tickLen = 10 * textScale;
    const sign = align === 'left' ? -1 : 1;
    const tickYs =
      dir === 'up'
        ? labels.map((_, i) => edgeY + 14 * textScale + (labels.length - 1 - i) * step)
        : labels.map((_, i) => edgeY - 14 * textScale - i * step);
    const startY = dir === 'up' ? Math.min(...barYs) : Math.max(...barYs);
    const endY = dir === 'up' ? Math.max(...tickYs) : Math.min(...tickYs);
    dxf.line(fx, startY, fx, endY, 'STIRRUP');
    for (const by of barYs) {
      dxf.circle(fx, by, 1.6 * textScale, 'STIRRUP');
    }
    labels.forEach((lbl, idx) => {
      const ty = tickYs[idx];
      dxf.line(fx, ty, fx + sign * tickLen, ty, 'STIRRUP');
      dxf.text(
        fx + sign * (tickLen + 2.5 * textScale),
        ty,
        fH,
        lbl,
        'STIRRUP',
        align === 'left' ? 'right' : 'left',
        true
      );
    });
  };

  for (let i = 0; i < nSpans; i++) {
    const sp = spans[i];
    const sx = spanStarts[i];
    const spLen = Math.max(sp.lengthCm, 50);
    const spBotY = beamTopY - sp.h;
    const yDivTop = yTop1;
    const yDivBot = spBotY + barCover;
    const yMid = (yDivTop + yDivBot) / 2;

    const endCm = computeBeamStirrupEndZoneCm(sp, params, beamKind);
    // First closed hoop strictly <= 5 cm from support face (規範 18.6.4.4)
    const firstOffsetCm = Math.min(5, sp.firstStirrupOffsetCm ?? 5, endCm * 0.25);
    const x0 = sx + firstOffsetCm;
    const x1 = sx + endCm;
    const x2 = sx + spLen - endCm;
    const x3 = sx + spLen - firstOffsetCm;

    const dM = sp.stirrupBar.metricName;
    const sLeft = Math.max(1, sp.stirrupSpacingLeftCm ?? sp.stirrupSpacingEndCm);
    const sRight = Math.max(1, sp.stirrupSpacingRightCm ?? sp.stirrupSpacingEndCm);
    const sMid = Math.max(1, sp.stirrupSpacingMidCm);
    const nLeft = Math.max(1, Math.ceil(Math.max(0, endCm - firstOffsetCm) / sLeft) + 1);
    const nRight = Math.max(1, Math.ceil(Math.max(0, endCm - firstOffsetCm) / sRight) + 1);

    // 4 vertical green dividers + 45° diagonal tick slashes
    const stTick = 3.0 * textScale;
    for (const dx of [x0, x1, x2, x3]) {
      dxf.line(dx, yDivBot, dx, yDivTop, 'STIRRUP');
      dxf.line(dx - stTick, yMid - stTick, dx + stTick, yMid + stTick, 'STIRRUP');
    }

    // 3 broken horizontal segments with centered inline stirrup text
    const stZones = [
      { xa: x0, xb: x1, label: `${nLeft}-${dM}@${sLeft}` },
      { xa: x1, xb: x2, label: `${dM}@${sMid}` },
      { xa: x2, xb: x3, label: `${nRight}-${dM}@${sRight}` },
    ];
    const stTextH = 8.0 * textScale;
    for (const z of stZones) {
      const zw = z.xb - z.xa;
      const cx = (z.xa + z.xb) / 2;
      const textHalfW = Math.min(zw * 0.42, z.label.length * stTextH * 0.36 + 4);
      if (cx - textHalfW > z.xa + 2) {
        dxf.line(z.xa, yMid, cx - textHalfW, yMid, 'STIRRUP');
      }
      if (cx + textHalfW < z.xb - 2) {
        dxf.line(cx + textHalfW, yMid, z.xb, yMid, 'STIRRUP');
      }
      dxf.text(cx, yMid, stTextH, z.label, 'STIRRUP', 'center', true);
    }

    // Main rebar leader flags above & below beam (dots strictly match physical layers drawn)
    const plan = cutoffPlans[i];
    const topL = plan.topLeftLabels;
    const topM = plan.topMidLabels;
    const topR = plan.topRightLabels;
    const botL = plan.botLeftLabels;
    const botM = plan.botMidLabels;
    const botR = plan.botRightLabels;

    const yBotSpan2 = yDivBot + layerGap;
    const topLeftYs = plan.leftHasTopL2 || allTopL2 ? [yTop1, yTop2] : [yTop1];
    const topMidYs = plan.midHasTopLayer2 || allTopL2 ? [yTop1, yTop2] : [yTop1];
    const topRightYs = plan.rightHasTopL2 || allTopL2 ? [yTop1, yTop2] : [yTop1];
    const botLeftYs = plan.leftHasBotL2 || allBotL2 ? [yDivBot, yBotSpan2] : [yDivBot];
    const botMidYs = plan.midHasBotLayer2 || allBotL2 ? [yDivBot, yBotSpan2] : [yDivBot];
    const botRightYs = plan.rightHasBotL2 || allBotL2 ? [yDivBot, yBotSpan2] : [yDivBot];

    const leftFlagX = sx + Math.max(18, Math.min(endCm * 0.25, spLen * 0.06));
    const midFlagX = sx + spLen * 0.47;
    const rightFlagX = sx + spLen - Math.max(18, Math.min(endCm * 0.25, spLen * 0.06));

    if (plan.topUniform) {
      drawLeaderFlag(midFlagX, topMidYs, topM, 'up', beamTopY, 'right');
    } else {
      drawLeaderFlag(leftFlagX, topLeftYs, topL, 'up', beamTopY, 'right');
      drawLeaderFlag(midFlagX, topMidYs, topM, 'up', beamTopY, 'right');
      drawLeaderFlag(rightFlagX, topRightYs, topR, 'up', beamTopY, 'left');
    }

    if (plan.botUniform) {
      drawLeaderFlag(midFlagX, botMidYs, botM, 'down', spBotY, 'right');
    } else {
      drawLeaderFlag(leftFlagX, botLeftYs, botL, 'down', spBotY, 'right');
      drawLeaderFlag(midFlagX, botMidYs, botM, 'down', spBotY, 'right');
      drawLeaderFlag(rightFlagX, botRightYs, botR, 'down', spBotY, 'left');
    }

    // Cyan underlined span title centered below beam
    const titleStr = `${formatStoryMemberLabel(sp.story, sp.label)} (${sp.b}x${sp.h})`;
    const titleH = 12.5 * textScale;
    const titleCx = sx + spLen / 2;
    const titleY = beamBotBaseY - stubH - (anyBotCutDim ? 54 : 36) * textScale;
    const titleHalfW = (titleStr.length * titleH * 0.36) + 6;
    dxf.text(titleCx, titleY, titleH, titleStr, 'B-TITLE', 'center');
    dxf.line(titleCx - titleHalfW, titleY - 3.5 * textScale, titleCx + titleHalfW, titleY - 3.5 * textScale, 'B-TITLE');
  }

  // Cyan column structural grid-axis bubbles (X1..Xn or Y1..Ym) + vertical centerlines above each column
  const resolvedAxisLabels: Array<string | null> = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (!supports[i]) return null;
    if (row.jointAxisLabels?.[i]) return row.jointAxisLabels[i];
    if (i < nSpans && spans[i].leftColAxisLabel) return spans[i].leftColAxisLabel!;
    if (i > 0 && spans[i - 1].rightColAxisLabel) return spans[i - 1].rightColAxisLabel!;
    return null;
  });

  const maxRowTopCutOffset = cutoffPlans.reduce((best, plan) => {
    const maxTopRows = Math.max(
      plan.topLeftLabels.length,
      plan.topMidLabels.length,
      plan.topRightLabels.length
    );
    const hasTopCut = plan.hasLeftTopCut || plan.hasRightTopCut;
    const need = hasTopCut
      ? (maxTopRows >= 2 ? 46 : 34) * textScale + 14 * textScale
      : (maxTopRows >= 2 ? 32 : 22) * textScale;
    return Math.max(best, need);
  }, 24 * textScale);

  const hasAnyAxisBubble = resolvedAxisLabels.some((lbl) => Boolean(lbl));
  const axisBubbleR = 14 * textScale;
  const hasUpperStub = !row.isTopStory && !isSecondaryBeam;
  const upperColTopY = hasUpperStub ? beamTopY + stubH : beamTopY;
  const axisBubbleCy = Math.max(upperColTopY + 10 * textScale, beamTopY + maxRowTopCutOffset + 6 * textScale) + axisBubbleR;

  if (hasAnyAxisBubble) {
    for (let i = 0; i <= nSpans; i++) {
      const axisLbl = resolvedAxisLabels[i];
      if (!supports[i] || !axisLbl) continue;
      const topCenter = (jointTopL[i] + jointTopR[i]) / 2;
      const axisCx = hasUpperStub ? topCenter + stubH * upperSlopes[i] : topCenter;
      const isCompound = axisLbl.includes('/') || axisLbl.length > 3;
      const bubbleR = isCompound ? axisBubbleR * 1.25 : axisBubbleR;
      const txtH = (isCompound ? 8.2 : 10.0) * textScale;
      // Vertical centerline from bubble bottom down to upper column break line / beam top
      dxf.line(axisCx, upperColTopY, axisCx, axisBubbleCy - bubbleR, 'C-4');
      dxf.circle(axisCx, axisBubbleCy, bubbleR, 'C-4');
      dxf.text(axisCx, axisBubbleCy, txtH, axisLbl, 'C-4', 'center', true);
    }
  }

  const rowTopY = hasAnyAxisBubble
    ? axisBubbleCy + axisBubbleR * 1.35 + 8 * textScale
    : beamTopY + Math.max(stubH + 14, 62 * textScale);

  return {
    width: (rowRightContinues ? rightContX : endTotalX) - (rowLeftContinues ? leftContX : originX),
    topY: rowTopY,
    bottomY: beamBotBaseY - stubH - (anyBotCutDim ? 66 : 48) * textScale,
  };
}

function appendBeamDrawing(
  dxf: DxfBuilder,
  design: BeamRebarDesignResult,
  params: ConcreteDesignParams,
  originX: number,
  originY: number,
  jointLabels?: Array<string | null>,
  jointAxisLabels?: Array<string | null>,
  jointWidthsCm?: number[],
  storyOrder?: string[],
  beamKind: 'girder' | 'secondary' = 'girder'
): number {
  const fallbackColW = Math.max(50, Math.round((design.b * 1.25) / 5) * 5);
  const leftColW =
    jointWidthsCm && jointWidthsCm[0] > 0
      ? jointWidthsCm[0]
      : design.leftColWidthCm && design.leftColWidthCm > 0
      ? design.leftColWidthCm
      : fallbackColW;
  const rightColW =
    jointWidthsCm && jointWidthsCm.length >= 2 && jointWidthsCm[jointWidthsCm.length - 1] > 0
      ? jointWidthsCm[jointWidthsCm.length - 1]
      : design.rightColWidthCm && design.rightColWidthCm > 0
      ? design.rightColWidthCm
      : fallbackColW;

  const row: BeamElevationRowData = {
    story: design.story,
    elevation: 0,
    isTopStory: isTopRoofStory(design.story, storyOrder),
    isActiveStory: true,
    spans: [design],
    jointSupports: [true, true],
    jointLabels: [jointLabels?.[0] ?? null, jointLabels?.[1] ?? null],
    jointAxisLabels: [
      jointAxisLabels?.[0] ?? design.leftColAxisLabel ?? null,
      jointAxisLabels?.[1] ?? design.rightColAxisLabel ?? null,
    ],
    jointWidthsCm: [leftColW, rightColW],
    leftContinues: design.leftContinues,
    rightContinues: design.rightContinues,
  };

  const bounds = drawTaiwanBeamElevationRowToDxf(dxf, row, originX, originY, params, beamKind);
  return bounds.topY - bounds.bottomY + 40;
}

function calcColumnDxfSheetHeight(design: ColumnRebarDesignResult): number {
  const s = Math.min(1.45, Math.max(0.95, Math.max(design.b, design.h) / 70));
  return Math.max(design.h + 195 * s, 240);
}

/**
 * Exports pure Column Cross-Section drawings (橫斷面圖: SECTION A-A End lo & SECTION B-B Mid side-by-side)
 * in 1:1 true-scale cm model space (without column elevation).
 */
function appendColumnDrawing(
  dxf: DxfBuilder,
  design: ColumnRebarDesignResult,
  params: ConcreteDesignParams,
  originX: number,
  originY: number
) {
  const { b, h, loCm, stirrupBar, mainBar, barCoords } = design;
  const midStirrup = getColumnMidZoneStirrup(design);
  const s = Math.min(1.45, Math.max(0.95, Math.max(b, h) / 70));
  const secGapX = Math.max(105, Math.round(92 * s));
  const padLeft = 72 * s;
  const padRight = 56 * s;
  const sheetW = Math.max(padLeft + b * 2 + secGapX + padRight, 460);
  const sheetH = calcColumnDxfSheetHeight(design);
  const frameLeftX = originX - 42 * s;
  const frameBotY = originY - 58 * s;

  const frameInset = 5 * s;
  dxf.rect(frameLeftX, frameBotY, sheetW, sheetH, 'STL');
  dxf.rect(
    frameLeftX + frameInset,
    frameBotY + frameInset,
    sheetW - frameInset * 2,
    sheetH - frameInset * 2,
    'C-TEXT'
  );

  const topInsideY = frameBotY + sheetH;
  dxf.text(
    frameLeftX + 18 * s,
    topInsideY - 22 * s,
    8.6 * s,
    `COLUMN CROSS-SECTION: ${design.label} (${design.sectionLabel}, X(${design.localAxisX ?? 'z'})/Y(${design.localAxisY ?? 'y'}) BETA=${Number((design.betaAngleDeg ?? 0).toFixed(1))}deg)`,
    'TEXT'
  );
  const colFc = design.fc ?? params.fc;
  const colFy = design.fy ?? params.fy;
  const colFys = design.fyt ?? params.fyt;
  const spacingNote = design.clause1845
    ? ` | Sctc/Sclr X=${design.clause1845.xFace.adjacentCtcCm}/${design.clause1845.xFace.adjacentClearCm} Y=${design.clause1845.yFace.adjacentCtcCm}/${design.clause1845.yFace.adjacentClearCm}cm hx=${design.hxCm}cm (Sec ${design.clause1845.lateralSupportClause})`
    : '';
  dxf.text(
    frameLeftX + 18 * s,
    topInsideY - 35 * s,
    4.9 * s,
    `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${colFc} | fy=${colFy} | fys=${colFys} kgf/cm2 | ${design.rebarSummaryText}${spacingNote}`,
    'C-TEXT'
  );

  // Side-by-side Column Cross-Sections: Left = SECTION A-A (END lo), Right = SECTION B-B (MID)
  const contentW = b * 2 + secGapX;
  const sxEnd = frameLeftX + Math.max(padLeft, (sheetW - contentW) / 2);
  const sxMid = sxEnd + b + secGapX;
  const secOy = frameBotY + 62 * s;

  const drawColumnCrossSectionAt = (
    ox: number,
    oy: number,
    zoneTitle: string,
    zoneStirrupBar: { size: string; db: number },
    zoneSpacingCm: number,
    zoneLegsX: number,
    zoneLegsY: number
  ) => {
    dxf.rect(ox, oy, b, h, 'C-MAIN');
    const colSteel = buildColumnCrossSectionSteelGeometry({
      b,
      h,
      cover: params.cover,
      stirrupDb: zoneStirrupBar.db,
      mainDb: mainBar.db,
      nx: design.nx,
      ny: design.ny,
      legsX: zoneLegsX,
      legsY: zoneLegsY,
      barCoords,
    });
    drawSectionPrimitivesToDxf(dxf, colSteel.outerHoop, ox, oy, 'C-6');
    drawSectionPrimitivesToDxf(dxf, colSteel.crossties, ox, oy, 'C-6');

    for (const pt of barCoords) {
      dxf.circle(ox + pt.x, oy + pt.y, mainBar.db / 2, 'C-6');
    }

    dxf.dimensionHorizontal(ox, ox + b, oy, -18, `b=${b}cm [X:${design.localAxisX ?? 'z'}]`, 0.95);
    dxf.dimensionVertical(oy, oy + h, ox, -18, `h=${h}cm [Y:${design.localAxisY ?? 'y'}]`, 0.95);
    dxf.text(ox + b / 2, oy + h + 14, 5.8, zoneTitle, 'TEXT', 'center');
    dxf.text(
      ox + b / 2,
      oy - 38,
      4.5,
      `MAIN: ${design.totalBars}-${mainBar.size} | HOOP: ${zoneStirrupBar.size}@${zoneSpacingCm} (${zoneLegsX}x${zoneLegsY}L)`,
      'C-TEXT',
      'center'
    );
  };

  // Left: SECTION A-A (End Confinement Zone lo)
  drawColumnCrossSectionAt(
    sxEnd,
    secOy,
    `SECTION A-A (END lo=${loCm}cm)`,
    stirrupBar,
    design.stirrupSpacingEndCm,
    design.legsX,
    design.legsY
  );

  // Right: SECTION B-B (Mid Non-Confined Zone)
  drawColumnCrossSectionAt(
    sxMid,
    secOy,
    'SECTION B-B (MID NON-CONFINED)',
    midStirrup.stirrupBar,
    midStirrup.spacingCm,
    midStirrup.legsX,
    midStirrup.legsY
  );
}

function appendContinuousBeamDrawing(
  dxf: DxfBuilder,
  spans: BeamRebarDesignResult[],
  activeDesign: BeamRebarDesignResult,
  params: ConcreteDesignParams,
  originX: number,
  originY: number,
  jointSupports?: boolean[],
  jointLabels?: Array<string | null>,
  jointAxisLabels?: Array<string | null>,
  jointWidthsCm?: number[],
  storyOrder?: string[],
  beamKind: 'girder' | 'secondary' = 'girder'
): number {
  const nSpans = spans.length;
  const fallbackColW = Math.max(50, Math.round((activeDesign.b * 1.25) / 5) * 5);
  const row: BeamElevationRowData = {
    story: activeDesign.story,
    elevation: 0,
    isTopStory: isTopRoofStory(activeDesign.story, storyOrder),
    isActiveStory: true,
    spans,
    jointSupports: Array.from({ length: nSpans + 1 }, (_, i) =>
      i === 0 || i === nSpans ? true : Boolean(jointSupports?.[i] ?? true)
    ),
    jointLabels: Array.from({ length: nSpans + 1 }, (_, i) => jointLabels?.[i] ?? null),
    jointAxisLabels: Array.from({ length: nSpans + 1 }, (_, i) => {
      if (jointAxisLabels?.[i]) return jointAxisLabels[i];
      if (i < nSpans && spans[i].leftColAxisLabel) return spans[i].leftColAxisLabel!;
      if (i > 0 && spans[i - 1].rightColAxisLabel) return spans[i - 1].rightColAxisLabel!;
      return null;
    }),
    jointWidthsCm: Array.from({ length: nSpans + 1 }, (_, i) => {
      if (jointWidthsCm?.[i] && jointWidthsCm[i] > 0) return jointWidthsCm[i];
      if (i < nSpans && spans[i].leftColWidthCm) return spans[i].leftColWidthCm!;
      if (i > 0 && spans[i - 1].rightColWidthCm) return spans[i - 1].rightColWidthCm!;
      return fallbackColW;
    }),
    jointLowerSlopes: Array.from({ length: nSpans + 1 }, (_, i) => {
      if (i < nSpans && spans[i].leftColLowerSlope) return spans[i].leftColLowerSlope!;
      if (i > 0 && spans[i - 1].rightColLowerSlope) return spans[i - 1].rightColLowerSlope!;
      return 0;
    }),
    jointUpperSlopes: Array.from({ length: nSpans + 1 }, (_, i) => {
      if (i < nSpans && spans[i].leftColUpperSlope) return spans[i].leftColUpperSlope!;
      if (i > 0 && spans[i - 1].rightColUpperSlope) return spans[i - 1].rightColUpperSlope!;
      return 0;
    }),
    leftContinues: spans[0]?.leftContinues,
    rightContinues: spans[nSpans - 1]?.rightContinues,
  };
  const bounds = drawTaiwanBeamElevationRowToDxf(dxf, row, originX, originY, params, beamKind);
  return bounds.topY - bounds.bottomY + 40;
}

function appendStackedBeamElevationRowsToDxf(
  dxf: DxfBuilder,
  rows: BeamElevationRowData[],
  originX: number,
  originY: number,
  params?: ConcreteDesignParams,
  beamKind: 'girder' | 'secondary' = 'girder'
): number {
  let cursorY = originY;
  let totalHeight = 0;
  for (let i = 0; i < rows.length; i++) {
    const b = drawTaiwanBeamElevationRowToDxf(dxf, rows[i], originX, cursorY, params, beamKind);
    const rowSpanH = b.topY - b.bottomY + 55;
    cursorY -= rowSpanH;
    totalHeight += rowSpanH;
  }
  return totalHeight;
}

function sortBeamsForDxf(beams: BeamRebarDesignResult[], storyOrder?: string[]): BeamRebarDesignResult[] {
  const rank = new Map<string, number>();
  storyOrder?.forEach((s, i) => rank.set(s, i));
  return [...beams].sort((a, b) => compareBeamDesignsBySectionAndMember(a, b, rank));
}

const DXF_ISO_SHEET_MM: Record<'A0' | 'A1' | 'A2' | 'A3' | 'A4', { w: number; h: number; m: number }> = {
  A0: { w: 1189, h: 841, m: 20 },
  A1: { w: 841, h: 594, m: 15 },
  A2: { w: 594, h: 420, m: 12 },
  A3: { w: 420, h: 297, m: 10 },
  A4: { w: 297, h: 210, m: 8 },
};

/**
 * Consolidates ALL beam cross-sections onto dedicated, true-scale (1:1 cm model space) DXF sheets
 * with crisp white TABLE borders and columns for Start (End I) / Mid (Center M) / End (End J),
 * automatically paginating into sheets sized to the requested ISO paper frame & plotting scale.
 */
function appendConsolidatedBeamSectionsSheets(
  dxf: DxfBuilder,
  beams: BeamRebarDesignResult[],
  params: ConcreteDesignParams,
  originX: number,
  startY: number,
  storyOrder?: string[],
  drawingScale = 20,
  sheetSize: 'A0' | 'A1' | 'A2' | 'A3' | 'A4' = 'A1'
): number {
  const sorted = sortBeamsForDxf(beams, storyOrder);
  if (sorted.length === 0) return startY;

  const iso = DXF_ISO_SHEET_MM[sheetSize] || DXF_ISO_SHEET_MM.A1;
  const scaleFactor = Math.max(5, drawingScale);
  // Real-world cm occupied by the selected ISO paper frame at 1:drawingScale
  const paperWcm = (iso.w / 10) * scaleFactor;
  const paperHcm = (iso.h / 10) * scaleFactor;
  const marginCm = (iso.m / 10) * scaleFactor;

  let maxVisualW = 100;
  let maxLeftSpan = 35;
  let maxRightSpan = 65;
  for (const sp of sorted) {
    const g = getDxfBeamSectionGeomCm(sp.b, sp.h);
    const lSpan = sp.b / 2 + g.slabExt;
    const rSpan = sp.b / 2 + g.slabExt + g.dimRightOff + g.extOver;
    if (lSpan > maxLeftSpan) maxLeftSpan = lSpan;
    if (rSpan > maxRightSpan) maxRightSpan = rSpan;
    if (lSpan + rSpan > maxVisualW) maxVisualW = lSpan + rSpan;
  }

  const idColW = 135;
  const minColW = Math.max(Math.ceil(maxVisualW + 52), 185);
  const availInnerW = Math.max(0, paperWcm - marginCm * 2 - idColW);
  const colW = Math.max(minColW, Math.floor(availInnerW / 3));
  const tableW = idColW + colW * 3;
  const sheetW = Math.max(paperWcm, tableW + marginCm * 2);
  const headerH = 58;
  const tableHeaderH = 26;
  const footerH = 24;
  const availRowsH = Math.max(240, paperHcm - marginCm * 2 - headerH - tableHeaderH - footerH);

  // Paginate rows cleanly by true-scale cm height (never shrinking beam geometry)
  const pages: Array<Array<{ beam: BeamRebarDesignResult; rowH: number; topPad: number }>> = [];
  let curPage: Array<{ beam: BeamRebarDesignResult; rowH: number; topPad: number }> = [];
  let usedH = 0;

  for (const sp of sorted) {
    const g = getDxfBeamSectionGeomCm(sp.b, sp.h);
    const topPad = Math.max(8, Math.round(sp.h * 0.12));
    const rowH = Math.ceil(topPad + sp.h + g.dimBotOff + 32);
    if (curPage.length > 0 && usedH + rowH > availRowsH) {
      pages.push(curPage);
      curPage = [{ beam: sp, rowH, topPad }];
      usedH = rowH;
    } else {
      curPage.push({ beam: sp, rowH, topPad });
      usedH += rowH;
    }
  }
  if (curPage.length > 0) pages.push(curPage);

  const totalPages = pages.length;
  const rightBias = (maxRightSpan - maxLeftSpan) / 2;
  let cursorY = startY;

  for (let p = 0; p < totalPages; p++) {
    const pageRows = pages[p];
    const totalRowsH = pageRows.reduce((a, r) => a + r.rowH, 0);
    const sheetH = Math.max(paperHcm, totalRowsH + headerH + tableHeaderH + footerH + marginCm * 2);
    const sheetBottomY = cursorY - sheetH;
    const tableLeftX = originX + marginCm;
    const tableRightX = tableLeftX + tableW;
    const tableTopY = cursorY - marginCm - headerH;
    const headerBotY = tableTopY - tableHeaderH;
    const tableBotY = headerBotY - totalRowsH;

    // Outer ISO Sheet Frame (exact 1:drawingScale paper size in cm)
    dxf.rect(originX, sheetBottomY, sheetW, sheetH, 'STL');
    dxf.rect(
      originX + marginCm * 0.4,
      sheetBottomY + marginCm * 0.4,
      sheetW - marginCm * 0.8,
      sheetH - marginCm * 0.8,
      'C-TEXT'
    );

    const firstB = pageRows[0].beam;
    const lastB = pageRows[pageRows.length - 1].beam;
    const rangeLabel =
      pageRows.length === 1
        ? formatStoryMemberLabel(firstB.story, firstB.label)
        : `${stripStoryPrefixFromLabel(firstB.story, firstB.label)} ~ ${stripStoryPrefixFromLabel(lastB.story, lastB.label)}`;

    const pageFcLabel = formatUniqueStrengthLabel(
      pageRows.map((r) => r.beam.fc),
      params.fc
    );
    const pageFyLabel = formatUniqueStrengthLabel(
      pageRows.map((r) => r.beam.fy),
      params.fy
    );
    const pageFysLabel = formatUniqueStrengthLabel(
      pageRows.map((r) => r.beam.fyt),
      params.fyt
    );

    // Sheet Title & True Scale Stamp
    dxf.text(
      tableLeftX,
      cursorY - marginCm - 18,
      10.5,
      `BEAM CROSS-SECTIONS SHEET (${p + 1}/${totalPages}): ${rangeLabel} (SCALE 1:${drawingScale}, ${sheetSize})`,
      'TEXT'
    );
    dxf.text(
      tableLeftX,
      cursorY - marginCm - 36,
      6.0,
      `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${pageFcLabel} | fy=${pageFyLabel} | fys=${pageFysLabel} kgf/cm2 | START (I) / MID (M) / END (J) TRUE SCALE (1 UNIT = 1 CM)`,
      'B-TITLE'
    );

    // Crisp White Table Outer Frame & Column Dividers (matching MIDAS DShop schedule)
    const idDivX = tableLeftX + idColW;
    const col12X = idDivX + colW;
    const col23X = col12X + colW;
    dxf.rect(tableLeftX, tableBotY, tableW, tableTopY - tableBotY, 'TABLE');
    dxf.line(tableLeftX, headerBotY, tableRightX, headerBotY, 'TABLE');
    dxf.line(idDivX, tableTopY, idDivX, tableBotY, 'TABLE');
    dxf.line(col12X, tableTopY, col12X, tableBotY, 'TABLE');
    dxf.line(col23X, tableTopY, col23X, tableBotY, 'TABLE');

    // Table Column Headers
    const headerMidY = (tableTopY + headerBotY) / 2;
    dxf.text((tableLeftX + idDivX) / 2, headerMidY, 6.2, 'BEAM ID', 'TEXT', 'center', true);
    dxf.text((idDivX + col12X) / 2, headerMidY, 6.2, 'START (LEFT I)', 'B-TITLE', 'center', true);
    dxf.text((col12X + col23X) / 2, headerMidY, 6.2, 'MID (CENTER M)', 'TEXT', 'center', true);
    dxf.text((col23X + tableRightX) / 2, headerMidY, 6.2, 'END (RIGHT J)', 'B-TITLE', 'center', true);

    const colCenterXs = [
      idDivX + colW * 0.5 - rightBias,
      col12X + colW * 0.5 - rightBias,
      col23X + colW * 0.5 - rightBias,
    ];

    let rowTopRuleY = headerBotY;
    pageRows.forEach((entry, idx) => {
      const { beam: sp, rowH, topPad } = entry;
      const secOy = rowTopRuleY - topPad - sp.h;
      const stMetric = sp.stirrupBar.metricName;
      const sLeft = sp.stirrupSpacingLeftCm ?? sp.stirrupSpacingEndCm;
      const sMid = sp.stirrupSpacingMidCm;
      const sRight = sp.stirrupSpacingRightCm ?? sp.stirrupSpacingEndCm;
      const legsLeft = sp.stirrupLegsLeft ?? sp.stirrupLegs;
      const legsMid = sp.stirrupLegsMid ?? 2;
      const legsRight = sp.stirrupLegsRight ?? sp.stirrupLegs;
      const midConfined = 2 * sp.h >= sp.lengthCm / 2;

      // Crisp white horizontal top rule directly above each row's beam cross-sections (matching screenshot)
      if (idx > 0) {
        dxf.line(tableLeftX, rowTopRuleY, tableRightX, rowTopRuleY, 'TABLE');
      }

      // Beam ID Cell
      const idMidY = rowTopRuleY - rowH * 0.45;
      dxf.text(tableLeftX + 10, idMidY + 12, 7.6, `${sp.label}`, 'TEXT');
      dxf.text(tableLeftX + 10, idMidY - 2, 5.4, `${sp.story} (${sp.b}x${sp.h})`, 'B-TITLE');
      dxf.text(tableLeftX + 10, idMidY - 14, 4.8, `L=${sp.lengthCm}cm`, 'STIRRUP');
      dxf.text(tableLeftX + 10, idMidY - 25, 4.5, `${stMetric}@${sLeft}/${sMid}/${sRight}`, 'STIRRUP');

      // Start (End I — 2h confinement zone), Mid (Center M), End (End J — 2h confinement zone)
      drawBeamSectionToDxf(
        dxf,
        colCenterXs[0] - sp.b / 2,
        secOy,
        sp.b,
        sp.h,
        params.cover,
        sp.stirrupBar.db,
        sp.zones.left,
        `${sp.label} START(I)`,
        legsLeft >= 3 ? `${stMetric}@${sLeft} (${legsLeft}L)` : `${stMetric}@${sLeft}`,
        legsLeft,
        true
      );
      drawBeamSectionToDxf(
        dxf,
        colCenterXs[1] - sp.b / 2,
        secOy,
        sp.b,
        sp.h,
        params.cover,
        sp.stirrupBar.db,
        sp.zones.mid,
        `${sp.label} MID(M)`,
        legsMid >= 3 ? `${stMetric}@${sMid} (${legsMid}L)` : `${stMetric}@${sMid}`,
        legsMid,
        midConfined
      );
      drawBeamSectionToDxf(
        dxf,
        colCenterXs[2] - sp.b / 2,
        secOy,
        sp.b,
        sp.h,
        params.cover,
        sp.stirrupBar.db,
        sp.zones.right,
        `${sp.label} END(J)`,
        legsRight >= 3 ? `${stMetric}@${sRight} (${legsRight}L)` : `${stMetric}@${sRight}`,
        legsRight,
        true
      );

      rowTopRuleY -= rowH;
    });

    cursorY = sheetBottomY - Math.max(80, marginCm * 2);
  }

  return cursorY;
}

export interface SingleMemberDxfOptions {
  mode?: 'elevation' | 'sections';
  beamStyle?: 'girder' | 'secondary';
  drawingScale?: number;
  sheetSize?: 'A0' | 'A1' | 'A2' | 'A3' | 'A4';
  allBeamDesigns?: BeamRebarDesignResult[];
  storyOrder?: string[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointAxisLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
}

export function generateSingleMemberDxf(
  design: RebarDesignResult,
  params: ConcreteDesignParams,
  continuousSpans?: BeamRebarDesignResult[],
  options?: SingleMemberDxfOptions
): string {
  const dxf = new DxfBuilder();
  const beamKind = options?.beamStyle ?? 'girder';
  if (design.kind === 'beam') {
    if (options?.mode === 'sections') {
      const targetBeams =
        options.allBeamDesigns && options.allBeamDesigns.length > 0
          ? options.allBeamDesigns
          : continuousSpans && continuousSpans.length >= 2
          ? continuousSpans
          : [design];
      appendConsolidatedBeamSectionsSheets(
        dxf,
        targetBeams,
        params,
        0,
        0,
        options.storyOrder,
        options.drawingScale ?? 20,
        options.sheetSize ?? 'A1'
      );
    } else if (options?.stackedElevationRows && options.stackedElevationRows.length > 0) {
      appendStackedBeamElevationRowsToDxf(dxf, options.stackedElevationRows, 0, 0, params, beamKind);
    } else if (continuousSpans && continuousSpans.length >= 2) {
      appendContinuousBeamDrawing(
        dxf,
        continuousSpans,
        design,
        params,
        0,
        0,
        options?.continuousJointSupports,
        options?.continuousJointLabels,
        options?.continuousJointAxisLabels,
        options?.continuousJointWidthsCm,
        options?.storyOrder,
        beamKind
      );
    } else {
      appendBeamDrawing(
        dxf,
        design,
        params,
        0,
        0,
        options?.continuousJointLabels,
        options?.continuousJointAxisLabels,
        options?.continuousJointWidthsCm,
        options?.storyOrder,
        beamKind
      );
    }
  } else {
    appendColumnDrawing(dxf, design, params, 0, 0);
  }
  return dxf.toDxfString();
}

export function generateBatchRebarDxf(
  designs: RebarDesignResult[],
  params: ConcreteDesignParams,
  drawingScale = 20
): string {
  const dxf = new DxfBuilder();
  const beamDesigns = designs.filter((d): d is BeamRebarDesignResult => d.kind === 'beam');
  const colDesigns = designs.filter((d): d is ColumnRebarDesignResult => d.kind === 'column');

  let cursorY = 0;

  // 1. Clean Beam Longitudinal Elevations (no embedded cross-sections)
  for (const design of beamDesigns) {
    const hUsed = appendBeamDrawing(dxf, design, params, 0, cursorY);
    cursorY -= hUsed + 85;
  }

  // 2. Consolidated & Paginated Beam Cross-Section Sheets (classified by Beam ID and End/Mid)
  if (beamDesigns.length > 0) {
    cursorY = appendConsolidatedBeamSectionsSheets(dxf, beamDesigns, params, 0, cursorY);
  }

  // 3. Column Cross-Sections paginated into ISO A1 frames side-by-side in the same DXF file
  if (colDesigns.length > 0) {
    appendColumnDesignsA1Grid(dxf, colDesigns, params, 0, cursorY, drawingScale);
  }

  return dxf.toDxfString();
}

function compareColumnLabelsNatural(a: string, b: string): number {
  const rx = /^([A-Za-z_-]*)(\d+)(.*)$/;
  const ma = a.match(rx);
  const mb = b.match(rx);
  if (ma && mb && ma[1] === mb[1]) {
    const diff = Number(ma[2]) - Number(mb[2]);
    if (diff !== 0) return diff;
    return ma[3].localeCompare(mb[3]);
  }
  return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * Draws a single column cross-section cell (End lo + Mid zones, hoops, crossties, longitudinal bars,
 * b/h dimensions, and local-axis annotation) inside the given table cell rectangle.
 */
function drawColumnDualSectionCellToDxf(
  dxf: DxfBuilder,
  design: ColumnRebarDesignResult,
  params: ConcreteDesignParams,
  x0: number,
  rowTopY: number,
  rowBotY: number,
  colW: number,
  maxColH: number,
  secGapX: number,
  dimLeftReserve: number,
  titlePrefix?: string
) {
  const { b, h, mainBar, stirrupBar, barCoords } = design;
  const midStirrup = getColumnMidZoneStirrup(design);
  const pairW = dimLeftReserve + b * 2 + secGapX;
  const sxEnd = x0 + (colW - pairW) / 2 + dimLeftReserve;
  const sxMid = sxEnd + b + secGapX;
  const secOy = rowBotY + 52 + Math.max(0, (maxColH - h) / 2);

  const axisX = design.localAxisX ?? 'z';
  const axisY = design.localAxisY ?? 'y';
  const headerText = titlePrefix
    ? `${titlePrefix} | ${b}x${h} | ${design.totalBars}-${mainBar.metricName}`
    : `${b}x${h} | ${design.totalBars}-${mainBar.metricName} | X(${axisX})/Y(${axisY})`;

  dxf.text(x0 + colW / 2, rowTopY - 16, 7.0, headerText, 'TEXT', 'center');

  const zones = [
    {
      ox: sxEnd,
      label: `END lo=${design.loCm}`,
      stBar: stirrupBar,
      spacing: design.stirrupSpacingEndCm,
      legsX: design.legsX,
      legsY: design.legsY,
      showDims: true,
    },
    {
      ox: sxMid,
      label: 'MID',
      stBar: midStirrup.stirrupBar,
      spacing: midStirrup.spacingCm,
      legsX: midStirrup.legsX,
      legsY: midStirrup.legsY,
      showDims: false,
    },
  ];

  for (const z of zones) {
    dxf.rect(z.ox, secOy, b, h, 'C-MAIN');
    const colSteel = buildColumnCrossSectionSteelGeometry({
      b,
      h,
      cover: params.cover,
      stirrupDb: z.stBar.db,
      mainDb: mainBar.db,
      nx: design.nx,
      ny: design.ny,
      legsX: z.legsX,
      legsY: z.legsY,
      barCoords,
    });
    drawSectionPrimitivesToDxf(dxf, colSteel.outerHoop, z.ox, secOy, 'C-6');
    drawSectionPrimitivesToDxf(dxf, colSteel.crossties, z.ox, secOy, 'C-6');
    for (const pt of barCoords) {
      dxf.circle(z.ox + pt.x, secOy + pt.y, mainBar.db / 2, 'C-6');
    }

    if (z.showDims) {
      dxf.dimensionHorizontal(z.ox, z.ox + b, secOy, -10, `${b}`, 0.75);
      dxf.dimensionVertical(secOy, secOy + h, z.ox, -10, `${h}`, 0.75);
    }

    dxf.text(z.ox + b / 2, secOy + h + 7, 5.8, z.label, 'C-4', 'center');
    dxf.text(
      z.ox + b / 2,
      rowBotY + 21,
      5.6,
      `${z.stBar.metricName}@${z.spacing} (${z.legsX}x${z.legsY}L)`,
      'C-TEXT',
      'center'
    );
  }

  dxf.text(
    x0 + colW / 2,
    rowBotY + 8,
    5.2,
    `rho=${(design.rhoG * 100).toFixed(2)}% | D/C=${design.pmUtilization.toFixed(2)} | BETA=${Number((design.betaAngleDeg ?? 0).toFixed(1))}deg`,
    'C-TEXT',
    'center'
  );
}

/**
 * Picks the smallest standard plotting scale >= requestedScale so at least one column cell
 * strictly fits inside a standard ISO A1 sheet frame (841x594 mm, 15 mm margin).
 */
function resolveA1ScaleForColumnCell(
  requestedScale: number,
  minInnerW: number,
  minInnerH: number
): { effectiveScale: number; paperWcm: number; paperHcm: number; marginCm: number } {
  const iso = DXF_ISO_SHEET_MM.A1;
  const base = Math.max(5, requestedScale);
  const candidates = Array.from(new Set([base, 20, 25, 30, 40, 50, 60, 75, 100]))
    .filter((s) => s >= base)
    .sort((a, b) => a - b);

  for (const sc of candidates) {
    const paperWcm = (iso.w / 10) * sc;
    const paperHcm = (iso.h / 10) * sc;
    const marginCm = (iso.m / 10) * sc;
    if (paperWcm - marginCm * 2 >= minInnerW && paperHcm - marginCm * 2 >= minInnerH) {
      return { effectiveScale: sc, paperWcm, paperHcm, marginCm };
    }
  }

  const neededSc = Math.ceil(
    Math.max(
      minInnerW / ((iso.w - iso.m * 2) / 10),
      minInnerH / ((iso.h - iso.m * 2) / 10)
    )
  );
  const effectiveScale = Math.max(base, neededSc);
  return {
    effectiveScale,
    paperWcm: (iso.w / 10) * effectiveScale,
    paperHcm: (iso.h / 10) * effectiveScale,
    marginCm: (iso.m / 10) * effectiveScale,
  };
}

/**
 * Appends a flat list of ColumnRebarDesignResult sorted naturally into ISO A1 sheet frames
 * placed side-by-side in the same DXF file (automatic Sheet 1/N, 2/N pagination).
 */
function appendColumnDesignsA1Grid(
  dxf: DxfBuilder,
  colDesigns: ColumnRebarDesignResult[],
  params: ConcreteDesignParams,
  originX: number,
  startY: number,
  drawingScale = 20
): number {
  if (colDesigns.length === 0) return startY;

  const sorted = [...colDesigns].sort((a, b) => {
    const cmpLabel = compareColumnLabelsNatural(
      stripStoryPrefixFromLabel(a.story, a.label),
      stripStoryPrefixFromLabel(b.story, b.label)
    );
    if (cmpLabel !== 0) return cmpLabel;
    return a.story.localeCompare(b.story, undefined, { numeric: true });
  });

  let maxColB = 60;
  let maxColH = 60;
  for (const d of sorted) {
    if (d.b > maxColB) maxColB = d.b;
    if (d.h > maxColH) maxColH = d.h;
  }

  const dimLeftReserve = 30;
  const secGapX = Math.max(40, Math.round(maxColB * 0.35));
  const cellPadX = 24;
  const colW = Math.max(240, dimLeftReserve + maxColB * 2 + secGapX + cellPadX * 2);
  const rowH = Math.max(185, maxColH + 114);
  const titleH = 54;
  const footerH = 22;

  const { effectiveScale, paperWcm, paperHcm, marginCm } = resolveA1ScaleForColumnCell(
    drawingScale,
    colW,
    titleH + rowH + footerH
  );

  const availW = paperWcm - marginCm * 2;
  const availH = paperHcm - marginCm * 2 - titleH - footerH;
  const colsPerPage = Math.max(1, Math.floor(availW / colW));
  const rowsPerPage = Math.max(1, Math.floor(availH / rowH));
  const perPage = colsPerPage * rowsPerPage;

  const pages: ColumnRebarDesignResult[][] = [];
  for (let i = 0; i < sorted.length; i += perPage) {
    pages.push(sorted.slice(i, i + perPage));
  }

  const totalPages = pages.length;
  const sheetGapX = Math.max(120, marginCm * 4);

  pages.forEach((pageItems, pIdx) => {
    const sx = originX + pIdx * (paperWcm + sheetGapX);
    const sheetTopY = startY;
    const sheetBotY = sheetTopY - paperHcm;
    const tableLeftX = sx + marginCm;
    const tableTopY = sheetTopY - marginCm - titleH;

    // Exact ISO A1 outer & inner sheet borders
    dxf.rect(sx, sheetBotY, paperWcm, paperHcm, 'STL');
    dxf.rect(
      sx + marginCm * 0.4,
      sheetBotY + marginCm * 0.4,
      paperWcm - marginCm * 0.8,
      paperHcm - marginCm * 0.8,
      'C-TEXT'
    );

    const firstTag = formatStoryMemberLabel(pageItems[0].story, pageItems[0].label);
    const lastTag = formatStoryMemberLabel(
      pageItems[pageItems.length - 1].story,
      pageItems[pageItems.length - 1].label
    );
    const rangeLabel = pageItems.length === 1 ? firstTag : `${firstTag} ~ ${lastTag}`;

    const fcStr = formatUniqueStrengthLabel(
      pageItems.map((d) => d.fc),
      params.fc
    );
    const fyStr = formatUniqueStrengthLabel(
      pageItems.map((d) => d.fy),
      params.fy
    );
    const fysStr = formatUniqueStrengthLabel(
      pageItems.map((d) => d.fyt),
      params.fyt
    );

    dxf.text(
      tableLeftX,
      sheetTopY - marginCm - 18,
      11.0,
      `COLUMN CROSS-SECTIONS (${pIdx + 1}/${totalPages}): ${rangeLabel} (SCALE 1:${effectiveScale}, A1)`,
      'TEXT'
    );
    dxf.text(
      tableLeftX,
      sheetTopY - marginCm - 36,
      6.2,
      `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${fcStr} | fy=${fyStr} | fys=${fysStr} kgf/cm2 | END (lo) & MID TRUE SCALE 1:1 (cm)`,
      'C-TEXT'
    );

    const actualCols = Math.min(colsPerPage, pageItems.length);
    const actualRows = Math.ceil(pageItems.length / colsPerPage);
    const gridW = actualCols * colW;
    const gridH = actualRows * rowH;
    const tableBotY = tableTopY - gridH;

    dxf.rect(tableLeftX, tableBotY, gridW, gridH, 'TABLE');
    for (let c = 1; c < actualCols; c++) {
      dxf.line(tableLeftX + c * colW, tableTopY, tableLeftX + c * colW, tableBotY, 'TABLE');
    }
    for (let r = 1; r < actualRows; r++) {
      dxf.line(tableLeftX, tableTopY - r * rowH, tableLeftX + gridW, tableTopY - r * rowH, 'TABLE');
    }

    pageItems.forEach((design, idx) => {
      const r = Math.floor(idx / colsPerPage);
      const c = idx % colsPerPage;
      const cellX = tableLeftX + c * colW;
      const cellTopY = tableTopY - r * rowH;
      const cellBotY = cellTopY - rowH;
      const titleTag = formatStoryMemberLabel(design.story, design.label);
      drawColumnDualSectionCellToDxf(
        dxf,
        design,
        params,
        cellX,
        cellTopY,
        cellBotY,
        colW,
        maxColH,
        secGapX,
        dimLeftReserve,
        titleTag
      );
    });

    dxf.text(
      sx + paperWcm - marginCm,
      sheetBotY + marginCm * 0.65,
      6.5,
      `SHEET ${pIdx + 1} / ${totalPages}  |  A1 (841x594mm)  |  SCALE 1:${effectiveScale}`,
      'TEXT',
      'right'
    );
  });

  return startY - paperHcm - 80;
}

/**
 * Exports ALL sorted RC Column Cross-Sections (柱橫斷面表) in 1:1 true-scale cm model space,
 * framed strictly inside standard ISO A1 borders (841x594 mm at 1:drawingScale).
 * Automatically paginates into 2 or more A1 sheets side-by-side inside ONE single .dxf file
 * whenever all columns/stories exceed a single A1 sheet.
 */
export function generateAllColumnsA1Dxf(
  stacks: ColumnStackEntry[],
  stories: string[],
  params: ConcreteDesignParams,
  drawingScale = 20
): string {
  const dxf = new DxfBuilder();
  if (stacks.length === 0 || stories.length === 0) return dxf.toDxfString();

  let maxColB = 60;
  let maxColH = 60;
  for (const st of stacks) {
    for (const cell of Object.values(st.byStory)) {
      if (cell.design.b > maxColB) maxColB = cell.design.b;
      if (cell.design.h > maxColH) maxColH = cell.design.h;
    }
  }

  const dimLeftReserve = 30;
  const secGapX = Math.max(40, Math.round(maxColB * 0.35));
  const cellPadX = 24;
  const colW = Math.max(240, dimLeftReserve + maxColB * 2 + secGapX + cellPadX * 2);
  const rowH = Math.max(185, maxColH + 114);
  const storyColW = 92;
  const titleH = 54;
  const tableHeaderH = 66;
  const footerH = 22;

  const { effectiveScale, paperWcm, paperHcm, marginCm } = resolveA1ScaleForColumnCell(
    drawingScale,
    storyColW + colW,
    titleH + tableHeaderH + rowH + footerH
  );

  const availColsW = paperWcm - marginCm * 2 - storyColW;
  const availRowsH = paperHcm - marginCm * 2 - titleH - tableHeaderH - footerH;
  const colsPerPage = Math.max(1, Math.floor(availColsW / colW));
  const rowsPerPage = Math.max(1, Math.floor(availRowsH / rowH));

  const stackGroups: ColumnStackEntry[][] = [];
  for (let i = 0; i < stacks.length; i += colsPerPage) {
    stackGroups.push(stacks.slice(i, i + colsPerPage));
  }

  const storyGroups: string[][] = [];
  for (let i = 0; i < stories.length; i += rowsPerPage) {
    storyGroups.push(stories.slice(i, i + rowsPerPage));
  }

  const pages: Array<{ pageStacks: ColumnStackEntry[]; pageStories: string[] }> = [];
  for (const sg of stackGroups) {
    for (const stg of storyGroups) {
      pages.push({ pageStacks: sg, pageStories: stg });
    }
  }

  const totalPages = pages.length;
  const sheetGapX = Math.max(120, marginCm * 4);

  pages.forEach(({ pageStacks, pageStories }, pIdx) => {
    const sx = pIdx * (paperWcm + sheetGapX);
    const sheetTopY = 0;
    const sheetBotY = sheetTopY - paperHcm;
    const tableLeftX = sx + marginCm;
    const tableTopY = sheetTopY - marginCm - titleH;
    const tableW = storyColW + pageStacks.length * colW;
    const tableH = tableHeaderH + pageStories.length * rowH;
    const tableBotY = tableTopY - tableH;

    // Exact ISO A1 outer & inner sheet borders
    dxf.rect(sx, sheetBotY, paperWcm, paperHcm, 'STL');
    dxf.rect(
      sx + marginCm * 0.4,
      sheetBotY + marginCm * 0.4,
      paperWcm - marginCm * 0.8,
      paperHcm - marginCm * 0.8,
      'C-TEXT'
    );

    // Collect designs on this A1 sheet for accurate material strength labels
    const pageDesigns: ColumnRebarDesignResult[] = [];
    for (const st of pageStacks) {
      for (const storyName of pageStories) {
        const cell = st.byStory[storyName];
        if (cell) pageDesigns.push(cell.design);
      }
    }

    const fcStr = formatUniqueStrengthLabel(
      pageDesigns.map((d) => d.fc),
      params.fc
    );
    const fyStr = formatUniqueStrengthLabel(
      pageDesigns.map((d) => d.fy),
      params.fy
    );
    const fysStr = formatUniqueStrengthLabel(
      pageDesigns.map((d) => d.fyt),
      params.fyt
    );

    const colRange =
      pageStacks.length === 1
        ? pageStacks[0].stackId
        : `${pageStacks[0].stackId} ~ ${pageStacks[pageStacks.length - 1].stackId}`;
    const storyRange =
      pageStories.length === 1
        ? pageStories[0]
        : `${pageStories[0]} ~ ${pageStories[pageStories.length - 1]}`;

    // Sheet Title & Code Stamp inside A1 top margin
    dxf.text(
      tableLeftX,
      sheetTopY - marginCm - 18,
      11.5,
      `COLUMN CROSS-SECTION SCHEDULE (${pIdx + 1}/${totalPages}): ${colRange} | ${storyRange} (SCALE 1:${effectiveScale}, A1)`,
      'TEXT'
    );
    dxf.text(
      tableLeftX,
      sheetTopY - marginCm - 36,
      6.4,
      `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${fcStr} | fy=${fyStr} | fys=${fysStr} kgf/cm2 | END (lo) & MID CROSS-SECTIONS | TRUE SCALE 1:1 (cm)`,
      'C-TEXT'
    );

    // Crisp White Table Outer Frame & Header Dividers
    dxf.rect(tableLeftX, tableBotY, tableW, tableH, 'TABLE');
    dxf.line(
      tableLeftX,
      tableTopY - tableHeaderH,
      tableLeftX + tableW,
      tableTopY - tableHeaderH,
      'TABLE'
    );
    dxf.line(tableLeftX + storyColW, tableTopY, tableLeftX + storyColW, tableBotY, 'TABLE');
    dxf.text(
      tableLeftX + storyColW / 2,
      tableTopY - tableHeaderH / 2 - 4,
      8.5,
      'STORY / COL',
      'TEXT',
      'center'
    );

    // Column Stack Headers
    pageStacks.forEach((stack, ci) => {
      const x0 = tableLeftX + storyColW + ci * colW;
      if (ci > 0) dxf.line(x0, tableTopY, x0, tableBotY, 'TABLE');
      const axisX = stack.localAxisX ?? 'z';
      const axisY = stack.localAxisY ?? 'y';
      const betaDeg = Number((stack.betaAngleDeg ?? 0).toFixed(1));
      dxf.text(x0 + colW / 2, tableTopY - 20, 10.5, stack.stackId, 'TEXT', 'center');
      dxf.text(x0 + colW / 2, tableTopY - 38, 6.8, `GRID: ${stack.gridTag}`, 'C-TEXT', 'center');
      dxf.text(
        x0 + colW / 2,
        tableTopY - 54,
        6.6,
        `X(${axisX})/Y(${axisY}) BETA=${betaDeg}deg`,
        'C-4',
        'center'
      );
    });

    // Story Rows & Dual Cross-Sections per Cell
    pageStories.forEach((storyName, ri) => {
      const rowTopY = tableTopY - tableHeaderH - ri * rowH;
      const rowBotY = rowTopY - rowH;
      if (ri > 0) dxf.line(tableLeftX, rowTopY, tableLeftX + tableW, rowTopY, 'TABLE');

      dxf.text(
        tableLeftX + storyColW / 2,
        (rowTopY + rowBotY) / 2 - 4,
        9.8,
        storyName,
        'TEXT',
        'center'
      );

      pageStacks.forEach((stack, ci) => {
        const x0 = tableLeftX + storyColW + ci * colW;
        const cell = stack.byStory[storyName];
        if (!cell) {
          dxf.text(x0 + colW / 2, (rowTopY + rowBotY) / 2 - 3, 9, '-', 'C-TEXT', 'center');
          return;
        }
        drawColumnDualSectionCellToDxf(
          dxf,
          cell.design,
          params,
          x0,
          rowTopY,
          rowBotY,
          colW,
          maxColH,
          secGapX,
          dimLeftReserve
        );
      });
    });

    // Bottom A1 Title Block Stamp
    dxf.text(
      tableLeftX,
      sheetBotY + marginCm * 0.65,
      6.0,
      `TOTAL COLUMNS: ${stacks.length} | STORIES: ${stories.length} | SORTED BY STACK & MIDAS LOCAL AXIS`,
      'C-TEXT'
    );
    dxf.text(
      sx + paperWcm - marginCm,
      sheetBotY + marginCm * 0.65,
      6.8,
      `SHEET ${pIdx + 1} / ${totalPages}  |  A1 (841x594mm)  |  SCALE 1:${effectiveScale}`,
      'TEXT',
      'right'
    );
  });

  return dxf.toDxfString();
}

/**
 * Exports a single ColumnScheduleSheetItem wrapped inside ISO A1 frame(s).
 */
export function generateColumnScheduleDxf(
  sheet: ColumnScheduleSheetItem,
  params: ConcreteDesignParams,
  drawingScale = 20
): string {
  return generateAllColumnsA1Dxf(sheet.stacks, sheet.stories, params, drawingScale);
}

