import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  BeamZoneRebar,
  ColumnRebarDesignResult,
  computeBeamStirrupEndZoneCm,
  computeGirderCutoffPlan,
  ConcreteDesignParams,
  isTopRoofStory,
  RebarDesignResult,
} from './twConcreteCode';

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
    vMiddle = false
  ) {
    const safe = content.replace(/[\r\n]+/g, ' ');
    const mode = align === true ? 'center' : align === false ? 'left' : align;
    const hCode = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    const vCode = vMiddle ? 2 : 0;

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
      ['STIRRUP', 3], // Green - Elevation stirrup zone dividers, inline callouts & bar leader flags
      ['B-TITLE', 4], // Cyan - Elevation underlined beam titles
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
      2, 'ENTITIES',
      ...this.entities,
      0, 'ENDSEC',
      0, 'EOF'
    );

    return out.join('\r\n') + '\r\n';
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
  bubbleLetter: string,
  stirrupNote: string
) {
  const slabH = Math.min(18, Math.max(12, h * 0.2));
  const slabExt = 20;

  // T-beam concrete outline with slab shoulders & break-lines (RC05 剖面 A style)
  dxf.line(ox - slabExt, oy + h, ox + b + slabExt, oy + h, 'C-MAIN');
  dxf.line(ox - slabExt, oy + h - slabH, ox, oy + h - slabH, 'C-MAIN');
  dxf.line(ox + b, oy + h - slabH, ox + b + slabExt, oy + h - slabH, 'C-MAIN');
  dxf.line(ox, oy + h - slabH, ox, oy, 'C-MAIN');
  dxf.line(ox, oy, ox + b, oy, 'C-MAIN');
  dxf.line(ox + b, oy, ox + b, oy + h - slabH, 'C-MAIN');
  dxf.breakLineV(ox - slabExt, oy + h - slabH, oy + h, 'C-MAIN');
  dxf.breakLineV(ox + b + slabExt, oy + h - slabH, oy + h, 'C-MAIN');

  // Closed seismic stirrup + 135-deg hook
  const inset = cover + stirrupDb / 2;
  dxf.rect(ox + inset, oy + inset, b - 2 * inset, h - 2 * inset, 'C-6');
  const hookLen = Math.max(7.5, 6 * stirrupDb);
  const hx = ox + b - inset;
  const hy = oy + h - inset;
  dxf.line(hx, hy, hx - hookLen * 0.7, hy - hookLen * 0.7, 'C-6');

  const getRowXs = (count: number, db: number): number[] => {
    if (count <= 0) return [];
    const xStart = ox + cover + stirrupDb + db / 2;
    const xEnd = ox + b - cover - stirrupDb - db / 2;
    if (count === 1) return [ox + b / 2];
    return Array.from({ length: count }, (_, i) => xStart + ((xEnd - xStart) * i) / (count - 1));
  };

  const rTop = zone.topBar.db / 2;
  const rBot = zone.botBar.db / 2;
  const yTop1 = oy + h - cover - stirrupDb - rTop;
  const yTop2 = yTop1 - Math.max(4.5, zone.topBar.db * 2);
  const yBot1 = oy + cover + stirrupDb + rBot;
  const yBot2 = yBot1 + Math.max(4.5, zone.botBar.db * 2);

  const top1Xs = getRowXs(zone.topLayers[0], zone.topBar.db);
  for (const cx of top1Xs) dxf.circle(cx, yTop1, rTop, 'C-6');
  for (const cx of getRowXs(zone.topLayers[1], zone.topBar.db)) dxf.circle(cx, yTop2, rTop, 'C-6');
  for (const cx of getRowXs(zone.botLayers[0], zone.botBar.db)) dxf.circle(cx, yBot1, rBot, 'C-6');
  for (const cx of getRowXs(zone.botLayers[1], zone.botBar.db)) dxf.circle(cx, yBot2, rBot, 'C-6');

  // Alternating crossties (隔根繫筋, RC05 剖面附註 2)
  if (top1Xs.length >= 3) {
    for (let i = 1; i < top1Xs.length - 1; i += 2) {
      dxf.line(top1Xs[i], yBot1 - rBot, top1Xs[i], yTop1 + rTop, 'C-6');
    }
  }

  // Waist bars if h > 90cm (RC05 Note 7)
  if (h > 90) {
    dxf.circle(ox + inset + 2, oy + h / 2, 0.9, 'C-6');
    dxf.circle(ox + b - inset - 2, oy + h / 2, 0.9, 'C-6');
  }

  // Dimensions & RC05 Section Title Bubble (crisp print-ready sizing)
  dxf.dimensionHorizontal(ox, ox + b, oy, -15, `b=${b} (<=15cm)`, 0.9);
  dxf.dimensionVertical(oy, oy + h, ox - slabExt, -16, `h=${h}`, 0.9);

  // Cyan title underline + bubble
  const titleY = oy - 38;
  const bubbleR = 10;
  const bubbleCx = ox + b + 16;
  dxf.text(ox + b / 2 - 12, titleY + 4.5, 6.0, sectionTag, 'TEXT', 'center');
  dxf.line(ox - 14, titleY, bubbleCx - bubbleR, titleY, 'C-4');
  dxf.circle(bubbleCx, titleY, bubbleR, 'C-4');
  dxf.line(bubbleCx - bubbleR, titleY, bubbleCx + bubbleR, titleY, 'C-4');
  dxf.text(bubbleCx, titleY + 2.2, 5.2, bubbleLetter, 'C-4', 'center');
  dxf.text(bubbleCx, titleY - 6.8, 3.6, '1:20', 'C-4', 'center');

  dxf.text(ox + b / 2, oy - 56, 4.8, `TOP: ${zone.topCount}-${zone.topBar.size} / BOT: ${zone.botCount}-${zone.botBar.size}`, 'TEXT', 'center');
  dxf.text(ox + b / 2, oy - 65, 4.5, `STIRRUP: ${stirrupNote}`, 'C-TEXT', 'center');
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

  const baseInsetL = Math.max(5, Math.min(10, leftColW * 0.18));
  const baseInsetR = Math.max(5, Math.min(10, rightColW * 0.18));
  const layerStepL = Math.max(4, Math.min(6, leftColW * 0.12));
  const layerStepR = Math.max(4, Math.min(6, rightColW * 0.12));
  const topInsetL1 = Math.abs(sL) > 0.01 ? baseInsetL + 3.5 : baseInsetL;
  const topInsetL2 = topInsetL1 + layerStepL;
  const botInsetL1 = baseInsetL;
  const botInsetL2 = botInsetL1 + layerStepL;
  const topInsetR1 = Math.abs(sR) > 0.01 ? baseInsetR + 3.5 : baseInsetR;
  const topInsetR2 = topInsetR1 + layerStepR;
  const botInsetR1 = baseInsetR;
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
    if (!isSecondaryBeam) {
      dxf.line(cx - riseY * sL, yBar + riseY, cx, yBar, 'REBAR');
    }
    return cx;
  };
  const drawRightBotHook = (yBar: number, inset: number, riseY: number): number => {
    const cx = colRightOuterX(yBar) - inset * lenR;
    if (!isSecondaryBeam) {
      dxf.line(cx, yBar, cx - riseY * sR, yBar + riseY, 'REBAR');
    }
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
    const drawTopCutDim = (xa: number, xb: number, valCm: number) => {
      dxf.line(xa, yTopDim - 11 * textScale, xa, yTopDim, 'STIRRUP');
      dxf.line(xb, yTopDim - 11 * textScale, xb, yTopDim, 'STIRRUP');
      dxf.line(xa, yTopDim, xb, yTopDim, 'STIRRUP');
      dxf.circle(xa, yTopDim, 2.0 * textScale, 'STIRRUP');
      dxf.circle(xb, yTopDim, 2.0 * textScale, 'STIRRUP');
      dxf.text((xa + xb) / 2, yTopDim + 4 * textScale, 8.2 * textScale, String(valCm), 'STIRRUP', 'center');
    };
    const yBotDim = spBotY - (maxBotRows >= 2 ? 48 : 36) * textScale;
    const drawBotCutDim = (xa: number, xb: number, valCm: number) => {
      dxf.line(xa, yBotDim + 12 * textScale, xa, yBotDim, 'STIRRUP');
      dxf.line(xb, yBotDim + 12 * textScale, xb, yBotDim, 'STIRRUP');
      dxf.line(xa, yBotDim, xb, yBotDim, 'STIRRUP');
      dxf.circle(xa, yBotDim, 2.0 * textScale, 'STIRRUP');
      dxf.circle(xb, yBotDim, 2.0 * textScale, 'STIRRUP');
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
      const baseInset = Math.max(5, Math.min(10, cw * 0.18));
      const extraInset = layerIndex === 1 ? Math.max(4, Math.min(6, cw * 0.12)) : 0;
      const colInset = Math.min(cw * 0.36, baseInset + extraInset);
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
      const baseInset = Math.max(5, Math.min(10, cw * 0.18));
      const extraInset = layerIndex === 1 ? Math.max(4, Math.min(6, cw * 0.12)) : 0;
      const colInset = Math.min(cw * 0.36, baseInset + extraInset);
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
    const x0 = sx + 2;
    const x1 = sx + endCm;
    const x2 = sx + spLen - endCm;
    const x3 = sx + spLen - 2;

    const dM = sp.stirrupBar.metricName;
    const sLeft = Math.max(1, sp.stirrupSpacingLeftCm ?? sp.stirrupSpacingEndCm);
    const sRight = Math.max(1, sp.stirrupSpacingRightCm ?? sp.stirrupSpacingEndCm);
    const sMid = Math.max(1, sp.stirrupSpacingMidCm);
    const nLeft = Math.max(1, Math.ceil(Math.max(0, endCm - 5) / sLeft) + 1);
    const nRight = Math.max(1, Math.ceil(Math.max(0, endCm - 5) / sRight) + 1);

    // 4 vertical green dividers + dot markers
    for (const dx of [x0, x1, x2, x3]) {
      dxf.line(dx, yDivBot, dx, yDivTop, 'STIRRUP');
      dxf.circle(dx, yMid, 1.8 * textScale, 'STIRRUP');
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
    const titleStr = `${sp.story} ${sp.label} (${sp.b}x${sp.h})`;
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

function appendColumnDrawing(
  dxf: DxfBuilder,
  design: ColumnRebarDesignResult,
  params: ConcreteDesignParams,
  originX: number,
  originY: number
) {
  const { b, h, lengthCm, loCm, stirrupBar, mainBar, barCoords } = design;
  const s = Math.min(1.6, Math.max(1.0, lengthCm / 320));
  const sheetW = Math.max(b * 2 + 340 * s, 560);
  const sheetH = Math.max(lengthCm + 175 * s, h + 280 * s);

  const frameInset = 6 * s;
  dxf.rect(originX - 55 * s, originY - 70 * s, sheetW, sheetH, 'STL');
  dxf.rect(originX - 55 * s + frameInset, originY - 70 * s + frameInset, sheetW - frameInset * 2, sheetH - frameInset * 2, 'C-TEXT');

  const topInsideY = originY - 70 * s + sheetH;
  dxf.text(
    originX - 28 * s,
    topInsideY - 26 * s,
    10.0 * s,
    `COLUMN REBAR DETAILING: ${design.label} (${design.sectionLabel}, H=${lengthCm}cm)`,
    'TEXT'
  );
  dxf.text(
    originX - 28 * s,
    topInsideY - 40 * s,
    5.8 * s,
    `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${params.fc} | fy=${params.fy} | ${design.rebarSummaryText}`,
    'C-TEXT'
  );

  // 1. Column Cross-Section (Left side)
  const sx = originX + 24 * s;
  const sy = originY + 80 * s;
  dxf.rect(sx, sy, b, h, 'C-MAIN');

  const inset = params.cover + stirrupBar.db / 2;
  dxf.rect(sx + inset, sy + inset, b - 2 * inset, h - 2 * inset, 'C-6');

  // 135-deg hook + interior crossties
  const hookLen = Math.max(7.5, 6 * stirrupBar.db);
  dxf.line(sx + b - inset, sy + h - inset, sx + b - inset - hookLen * 0.7, sy + h - inset - hookLen * 0.7, 'C-6');
  if (design.legsX >= 3) {
    const midY = sy + h / 2;
    dxf.line(sx + inset, midY, sx + b - inset, midY, 'C-6');
  }
  if (design.legsY >= 3) {
    const midX = sx + b / 2;
    dxf.line(midX, sy + inset, midX, sy + h - inset, 'C-6');
  }

  for (const pt of barCoords) {
    dxf.circle(sx + pt.x, sy + pt.y, mainBar.db / 2, 'C-6');
  }

  dxf.dimensionHorizontal(sx, sx + b, sy, -18, `b=${b} cm`, 0.95);
  dxf.dimensionVertical(sy, sy + h, sx, -18, `h=${h} cm`, 0.95);
  dxf.text(sx + b / 2, sy + h + 14, 6.2, `COLUMN SECTION A-A (${design.totalBars}-${mainBar.size})`, 'TEXT', 'center');
  dxf.text(sx + b / 2, sy - 38, 4.8, `HOOPS: ${stirrupBar.size}@${design.stirrupSpacingEndCm} (lo=${loCm}cm) / @${design.stirrupSpacingMidCm} (MID)`, 'C-TEXT', 'center');

  // 2. Column Elevation (Right side)
  const ex = sx + b + 145 * s;
  const ey = originY + 20;
  dxf.rect(ex, ey, b, lengthCm, 'C-MAIN');

  const uniqueXs = Array.from(new Set(barCoords.map((c) => Number(c.x.toFixed(1)))));
  for (const bx of uniqueXs) {
    dxf.line(ex + bx, ey, ex + bx, ey + lengthCm, 'C-6');
  }

  const sEnd = design.stirrupSpacingEndCm;
  const sMid = design.stirrupSpacingMidCm;
  for (let y = 5; y <= loCm; y += sEnd) {
    dxf.line(ex + inset, ey + y, ex + b - inset, ey + y, 'C-6');
  }
  for (let y = loCm + sMid; y < lengthCm - loCm; y += sMid) {
    dxf.line(ex + inset, ey + y, ex + b - inset, ey + y, 'C-6');
  }
  for (let y = lengthCm - loCm; y <= lengthCm - 5; y += sEnd) {
    dxf.line(ex + inset, ey + y, ex + b - inset, ey + y, 'C-6');
  }

  const elevDimScale = Math.min(1.25, s);
  dxf.dimensionVertical(ey, ey + lengthCm, ex, -18 * elevDimScale, `H=${lengthCm} cm`, elevDimScale);
  dxf.dimensionVertical(ey, ey + loCm, ex + b, 18 * elevDimScale, `lo=${loCm} (@${sEnd})`, elevDimScale);
  dxf.dimensionVertical(ey + loCm, ey + lengthCm - loCm, ex + b, 18 * elevDimScale, `MID (@${sMid})`, elevDimScale);
  dxf.dimensionVertical(ey + lengthCm - loCm, ey + lengthCm, ex + b, 18 * elevDimScale, `lo=${loCm} (@${sEnd})`, elevDimScale);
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
  return [...beams].sort((a, b) => {
    if (a.story !== b.story) {
      const ra = rank.get(a.story);
      const rb = rank.get(b.story);
      if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
      const cmpS = a.story.localeCompare(b.story, undefined, { numeric: true, sensitivity: 'base' });
      if (cmpS !== 0) return cmpS;
    }
    const cmpL = a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
    if (cmpL !== 0) return cmpL;
    return a.frameId.localeCompare(b.frameId, undefined, { numeric: true });
  });
}

/**
 * Consolidates ALL beam cross-sections onto dedicated, classified DXF sheets (sorted by Beam ID,
 * columns for Left End / Midspan / Right End), automatically paginating into additional sheets
 * whenever a sheet reaches capacity.
 */
function appendConsolidatedBeamSectionsSheets(
  dxf: DxfBuilder,
  beams: BeamRebarDesignResult[],
  params: ConcreteDesignParams,
  originX: number,
  startY: number,
  storyOrder?: string[]
): number {
  const sorted = sortBeamsForDxf(beams, storyOrder);
  if (sorted.length === 0) return startY;

  const maxRowsPerSheet = 4;
  const maxB = Math.max(...sorted.map((s) => s.b), 50);
  const colSpacing = Math.max(maxB + 155, 240);
  const idColW = 165;
  const sheetW = idColW + colSpacing * 3 + 95;
  const totalPages = Math.ceil(sorted.length / maxRowsPerSheet);

  let cursorY = startY;

  for (let p = 0; p < totalPages; p++) {
    const pageBeams = sorted.slice(p * maxRowsPerSheet, (p + 1) * maxRowsPerSheet);
    const rowHeights = pageBeams.map((sp) => Math.max(sp.h + 118, 205));
    const totalRowsH = rowHeights.reduce((a, b) => a + b, 0);
    const sheetH = totalRowsH + 115;
    const sheetBottomY = cursorY - sheetH;

    // Sheet Frame
    dxf.rect(originX - 48, sheetBottomY, sheetW, sheetH, 'STL');
    dxf.rect(originX - 42, sheetBottomY + 6, sheetW - 12, sheetH - 12, 'C-TEXT');

    const rangeLabel =
      pageBeams.length === 1
        ? `${pageBeams[0].story} ${pageBeams[0].label}`
        : `${pageBeams[0].label} ~ ${pageBeams[pageBeams.length - 1].label}`;

    // Sheet Title
    dxf.text(
      originX - 24,
      cursorY - 26,
      10.0,
      `BEAM CROSS-SECTIONS SHEET (${p + 1}/${totalPages}): ${rangeLabel} (TOTAL ${sorted.length} BEAMS)`,
      'TEXT'
    );
    dxf.text(
      originX - 24,
      cursorY - 42,
      5.8,
      `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${params.fc} | fy=${params.fy} | CLASSIFIED BY BEAM ID & END / MID SECTIONS`,
      'C-TEXT'
    );

    // Table Column Headers
    const headerY = cursorY - 64;
    const col1X = originX + idColW + 25;
    const col2X = col1X + colSpacing;
    const col3X = col2X + colSpacing;
    dxf.line(originX - 28, headerY - 8, originX - 48 + sheetW - 20, headerY - 8, 'C-TEXT');
    dxf.text(originX - 22, headerY, 6.0, 'BEAM ID', 'TEXT');
    dxf.text(col1X + maxB / 2, headerY, 6.0, 'END SECTION (LEFT I)', 'C-4', 'center');
    dxf.text(col2X + maxB / 2, headerY, 6.0, 'MID SECTION (MID M)', 'TEXT', 'center');
    dxf.text(col3X + maxB / 2, headerY, 6.0, 'END SECTION (RIGHT J)', 'C-4', 'center');

    let rowTopY = headerY - 22;
    pageBeams.forEach((sp, idx) => {
      const rh = rowHeights[idx];
      const secOy = rowTopY - sp.h - 14;

      if (idx > 0) {
        dxf.line(originX - 28, rowTopY + 6, originX - 48 + sheetW - 20, rowTopY + 6, 'C-TEXT');
      }

      // Beam ID Label Column
      dxf.text(originX - 22, secOy + sp.h * 0.68, 7.2, `${sp.label}`, 'TEXT');
      dxf.text(originX - 22, secOy + sp.h * 0.44, 5.0, `${sp.story} (${sp.sectionLabel})`, 'C-TEXT');
      dxf.text(originX - 22, secOy + sp.h * 0.24, 4.6, `${sp.lengthCm} cm`, 'C-TEXT');

      drawBeamSectionToDxf(
        dxf,
        col1X,
        secOy,
        sp.b,
        sp.h,
        params.cover,
        sp.stirrupBar.db,
        sp.zones.left,
        `${sp.label} END-L`,
        'L',
        `${sp.stirrupBar.size}@${sp.stirrupSpacingEndCm}cm`
      );
      drawBeamSectionToDxf(
        dxf,
        col2X,
        secOy,
        sp.b,
        sp.h,
        params.cover,
        sp.stirrupBar.db,
        sp.zones.mid,
        `${sp.label} MID`,
        'M',
        `${sp.stirrupBar.size}@${sp.stirrupSpacingMidCm}cm`
      );
      drawBeamSectionToDxf(
        dxf,
        col3X,
        secOy,
        sp.b,
        sp.h,
        params.cover,
        sp.stirrupBar.db,
        sp.zones.right,
        `${sp.label} END-R`,
        'R',
        `${sp.stirrupBar.size}@${sp.stirrupSpacingEndCm}cm`
      );

      rowTopY -= rh;
    });

    cursorY = sheetBottomY - 65;
  }

  return cursorY;
}

export interface SingleMemberDxfOptions {
  mode?: 'elevation' | 'sections';
  beamStyle?: 'girder' | 'secondary';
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
      appendConsolidatedBeamSectionsSheets(dxf, targetBeams, params, 0, 0, options.storyOrder);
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
  params: ConcreteDesignParams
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

  // 3. Columns (align top of each column sheet cleanly below cursorY so nothing overlaps)
  for (const design of colDesigns) {
    const s = Math.min(1.6, Math.max(1.0, design.lengthCm / 320));
    const colSheetH = Math.max(design.lengthCm + 175 * s, design.h + 280 * s);
    const colOriginY = cursorY - (colSheetH - 70 * s);
    appendColumnDrawing(dxf, design, params, 0, colOriginY);
    cursorY -= colSheetH + 85;
  }

  return dxf.toDxfString();
}
