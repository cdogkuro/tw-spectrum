import {
  BeamRebarDesignResult,
  BeamZoneRebar,
  ColumnRebarDesignResult,
  ConcreteDesignParams,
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
    // Exact RC05_V4.2_R1.dwg AutoCAD layer names & ACI colors
    const layers: Array<[string, number]> = [
      ['C-MAIN', 3], // Green - Concrete outline & break lines
      ['C-6', 6], // Magenta - Rebars, stirrups, hooks, crossties
      ['DIM', 1], // Red - Dimensions & arrowheads
      ['C-4', 4], // Cyan - Section cut symbols & callout bubbles
      ['TEXT', 2], // Yellow - Primary text, notes & outer border
      ['C-TEXT', 3], // Green - Subtitles & inner sheet dividers
      ['STL', 2], // Yellow - Sheet frame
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

function appendBeamDrawing(
  dxf: DxfBuilder,
  design: BeamRebarDesignResult,
  params: ConcreteDesignParams,
  originX: number,
  originY: number,
  jointLabels?: Array<string | null>,
  jointWidthsCm?: number[]
): number {
  const { h, lengthCm, endZoneLengthCm, zones } = design;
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
  const L = lengthCm;
  const s = Math.min(2.0, Math.max(1.0, (L + leftColW + rightColW) / 620));
  const colStub = Math.max(44, 40 * s);

  // Outer Yellow & Inner Green Sheet Border (Elevation only; cross-sections are on dedicated sheets)
  const sheetW = Math.max(L + leftColW + rightColW + 160 * s, 640);
  const topPad = colStub + 68 * s;
  const botPad = colStub + 58 * s;
  const sheetH = h + topPad + botPad;
  const borderX = originX - 65 * s;
  const borderY = originY - botPad;
  const frameInset = 6 * s;
  dxf.rect(borderX, borderY, sheetW, sheetH, 'STL');
  dxf.rect(borderX + frameInset, borderY + frameInset, sheetW - frameInset * 2, sheetH - frameInset * 2, 'C-TEXT');

  const elevX = originX + leftColW;
  const elevY = originY;

  dxf.text(
    borderX + 20 * s,
    elevY + h + colStub + 42 * s,
    10.5 * s,
    `BEAM ELEVATION DETAILING: ${design.label} (${design.sectionLabel}, ${L}cm)`,
    'TEXT'
  );
  dxf.text(
    borderX + 20 * s,
    elevY + h + colStub + 26 * s,
    6.0 * s,
    `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${params.fc} kgf/cm2 | fy=${params.fy} kgf/cm2 | ${design.rebarSummaryText}`,
    'C-TEXT'
  );

  // Left Support Column drawn at exact actual width leftColW (cm)
  dxf.line(elevX - leftColW, elevY - colStub, elevX - leftColW, elevY + h + colStub, 'C-MAIN');
  dxf.line(elevX, elevY + h, elevX, elevY + h + colStub, 'C-MAIN');
  dxf.line(elevX, elevY - colStub, elevX, elevY, 'C-MAIN');
  dxf.breakLineH(elevX - leftColW, elevX, elevY + h + colStub, 'C-MAIN', s);
  dxf.breakLineH(elevX - leftColW, elevX, elevY - colStub, 'C-MAIN', s);
  const leftTag = jointLabels?.[0] ? `${jointLabels[0]} (${leftColW})` : `${leftColW}cm`;
  dxf.text(elevX - leftColW / 2, elevY + h + colStub + 9 * s, 7.0 * s, leftTag, 'TEXT', 'center');

  // Right Support Column drawn at exact actual width rightColW (cm)
  dxf.line(elevX + L + rightColW, elevY - colStub, elevX + L + rightColW, elevY + h + colStub, 'C-MAIN');
  dxf.line(elevX + L, elevY + h, elevX + L, elevY + h + colStub, 'C-MAIN');
  dxf.line(elevX + L, elevY - colStub, elevX + L, elevY, 'C-MAIN');
  dxf.breakLineH(elevX + L, elevX + L + rightColW, elevY + h + colStub, 'C-MAIN', s);
  dxf.breakLineH(elevX + L, elevX + L + rightColW, elevY - colStub, 'C-MAIN', s);
  const rightRawLabel =
    jointLabels && jointLabels.length >= 2 ? jointLabels[jointLabels.length - 1] : null;
  const rightTag = rightRawLabel ? `${rightRawLabel} (${rightColW})` : `${rightColW}cm`;
  dxf.text(elevX + L + rightColW / 2, elevY + h + colStub + 9 * s, 7.0 * s, rightTag, 'TEXT', 'center');

  // Beam Span Top & Bottom Continuous Edges
  dxf.line(elevX, elevY, elevX + L, elevY, 'C-MAIN');
  dxf.line(elevX, elevY + h, elevX + L, elevY + h, 'C-MAIN');

  // Subtle secondary-beam framing markers within this column-to-column bay
  for (const offCm of design.secondaryBeamOffsetsCm || []) {
    const sbW = 30;
    const sbH = Math.round(h * 0.72);
    dxf.rect(elevX + offCm - sbW / 2, elevY + h - sbH, sbW, sbH, 'C-4');
    dxf.text(elevX + offCm, elevY + h - sbH - 7 * s, 4.8 * s, 'SB', 'C-4', 'center');
  }

  // Continuous Top & Bottom Longitudinal Bars with 90-deg hooks into columns (ldh)
  const yTop = elevY + h - params.cover - design.stirrupBar.db - zones.left.topBar.db / 2;
  const yBot = elevY + params.cover + design.stirrupBar.db + zones.mid.botBar.db / 2;
  const hookDrop = Math.min(h * 0.65, 38);
  const hookInsetL = Math.min(leftColW * 0.3, 8);
  const hookInsetR = Math.min(rightColW * 0.3, 8);

  // Top continuous bar + 90-deg hooks
  dxf.line(elevX - leftColW + hookInsetL, yTop, elevX + L + rightColW - hookInsetR, yTop, 'C-6');
  dxf.line(elevX - leftColW + hookInsetL, yTop, elevX - leftColW + hookInsetL, yTop - hookDrop, 'C-6');
  dxf.line(elevX + L + rightColW - hookInsetR, yTop, elevX + L + rightColW - hookInsetR, yTop - hookDrop, 'C-6');

  // Top midspan lap splice indicator
  dxf.line(elevX + L * 0.38, yTop - 3, elevX + L * 0.62, yTop - 3, 'C-6');

  // Bottom continuous bar + 90-deg hooks
  dxf.line(elevX - leftColW + hookInsetL, yBot, elevX + L + rightColW - hookInsetR, yBot, 'C-6');
  dxf.line(elevX - leftColW + hookInsetL, yBot, elevX - leftColW + hookInsetL, yBot + hookDrop, 'C-6');
  dxf.line(elevX + L + rightColW - hookInsetR, yBot, elevX + L + rightColW - hookInsetR, yBot + hookDrop, 'C-6');

  // Extra top end bars
  const cutoff = Math.round(L * 0.3);
  dxf.line(elevX - leftColW + Math.min(leftColW * 0.4, 14), yTop - 7, elevX + cutoff, yTop - 7, 'C-6');
  dxf.line(elevX + L - cutoff, yTop - 7, elevX + L + rightColW - Math.min(rightColW * 0.4, 14), yTop - 7, 'C-6');

  // Waist bar if h > 90cm
  if (h > 90) {
    dxf.line(
      elevX - leftColW + Math.min(leftColW * 0.4, 16),
      elevY + h / 2,
      elevX + L + rightColW - Math.min(rightColW * 0.4, 16),
      elevY + h / 2,
      'C-6'
    );
  }

  // Stirrup ticks along beam elevation (first at 5cm, end zones, mid zone)
  const effEndCm = Math.min(endZoneLengthCm, Math.floor(L * 0.45));
  const midCm = Math.max(0, L - effEndCm * 2);
  const sEnd = design.stirrupSpacingEndCm;
  const sMid = design.stirrupSpacingMidCm;
  for (let x = 5; x <= effEndCm; x += sEnd) {
    dxf.line(elevX + x, yBot - 1, elevX + x, yTop + 1, 'C-6');
  }
  for (let x = effEndCm + sMid; x < L - effEndCm; x += sMid) {
    dxf.line(elevX + x, yBot - 1, elevX + x, yTop + 1, 'C-6');
  }
  for (let x = L - effEndCm; x <= L - 5; x += sEnd) {
    dxf.line(elevX + x, yBot - 1, elevX + x, yTop + 1, 'C-6');
  }

  // Elevation Dimensions (Distance-only span & shear reinforcement labels, NO Ln)
  dxf.dimensionHorizontal(elevX, elevX + effEndCm, elevY + h, 20 * s, `${effEndCm} cm (${design.stirrupBar.size}@${sEnd})`, s * 0.92);
  dxf.dimensionHorizontal(elevX + effEndCm, elevX + L - effEndCm, elevY + h, 20 * s, `${midCm} cm (${design.stirrupBar.size}@${sMid})`, s * 0.92);
  dxf.dimensionHorizontal(elevX + L - effEndCm, elevX + L, elevY + h, 20 * s, `${effEndCm} cm (${design.stirrupBar.size}@${sEnd})`, s * 0.92);
  dxf.dimensionHorizontal(elevX, elevX + L, elevY, -34 * s, `${L} cm`, s);
  dxf.dimensionVertical(elevY, elevY + h, elevX - leftColW, -18 * s, `h=${h}`, s * 0.95);

  return sheetH;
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
  jointWidthsCm?: number[]
): number {
  const nSpans = spans.length;
  const supports: boolean[] = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (i === 0 || i === nSpans) return true;
    return jointSupports && jointSupports.length === nSpans + 1 ? Boolean(jointSupports[i]) : true;
  });

  const fallbackColW = Math.max(50, Math.round((activeDesign.b * 1.25) / 5) * 5);
  const colWidths: number[] = Array.from({ length: nSpans + 1 }, (_, i) => {
    if (!supports[i]) return 0;
    if (jointWidthsCm && jointWidthsCm.length === nSpans + 1 && jointWidthsCm[i] > 0) {
      return jointWidthsCm[i];
    }
    if (i < nSpans && spans[i].leftColWidthCm && spans[i].leftColWidthCm! > 0) {
      return spans[i].leftColWidthCm!;
    }
    if (i > 0 && spans[i - 1].rightColWidthCm && spans[i - 1].rightColWidthCm! > 0) {
      return spans[i - 1].rightColWidthCm!;
    }
    return fallbackColW;
  });

  const maxH = Math.max(...spans.map((s) => s.h), 60);
  const totalL = spans.reduce((acc, s) => acc + s.lengthCm, 0);
  const totalColW = colWidths.reduce((acc, w) => acc + w, 0);
  const totalW = totalL + totalColW;

  // Scale text, arrowheads, and vertical clearance proportionally to total continuous beam length
  const s = Math.min(2.6, Math.max(1.05, totalW / 750));
  const upperColStub = 46 * s;
  const lowerColStub = 40 * s;
  const topPad = 114 * s;
  const botPad = 88 * s;

  const sheetW = Math.max(totalW + 170 * s, 720);
  const sheetH = maxH + topPad + botPad;
  const borderX = originX - 85 * s;
  const borderY = originY - botPad;
  const frameInset = 6 * s;

  dxf.rect(borderX, borderY, sheetW, sheetH, 'STL');
  dxf.rect(borderX + frameInset, borderY + frameInset, sheetW - frameInset * 2, sheetH - frameInset * 2, 'C-TEXT');

  const elevY = originY;
  const beamTopY = elevY + maxH;

  const chainLabels = spans.map((sp) => sp.label).join(' - ');
  dxf.text(
    borderX + 22 * s,
    beamTopY + 91 * s,
    10.5 * s,
    `CONTINUOUS BEAM ELEVATION (${nSpans} SPANS): ${chainLabels} (${totalL}cm)`,
    'TEXT'
  );
  dxf.text(
    borderX + 22 * s,
    beamTopY + 76 * s,
    6.2 * s,
    `CODE: TWN-USD112 (${params.seismicClass}) | fc'=${params.fc} kgf/cm2 | fy=${params.fy} kgf/cm2`,
    'C-TEXT'
  );

  let cursorX = originX;
  const spanStarts: number[] = [];
  const jointXs: number[] = [];
  for (let i = 0; i < nSpans; i++) {
    const hasCol = supports[i];
    const cw = colWidths[i];
    jointXs.push(cursorX);
    if (hasCol && cw > 0) {
      const leftH = i > 0 ? spans[i - 1].h : spans[0].h;
      const rightH = spans[i].h;
      const jointBotY = beamTopY - Math.max(leftH, rightH);
      // Upper column stub drawn at exact actual width cw (cm)
      dxf.line(cursorX, beamTopY, cursorX, beamTopY + upperColStub, 'C-MAIN');
      dxf.line(cursorX + cw, beamTopY, cursorX + cw, beamTopY + upperColStub, 'C-MAIN');
      dxf.breakLineH(cursorX, cursorX + cw, beamTopY + upperColStub, 'C-MAIN', s);
      // Connected column ID & actual width cleanly above upper break line
      const rawLbl = jointLabels && jointLabels.length === nSpans + 1 ? jointLabels[i] : null;
      const colTag = rawLbl ? `${rawLbl} (${cw})` : `${cw}cm`;
      dxf.text(cursorX + cw / 2, beamTopY + upperColStub + 8 * s, 7.0 * s, colTag, 'TEXT', 'center');
      // Lower column stub (starts at beam soffit so beam bottom flows unbroken)
      dxf.line(cursorX, jointBotY, cursorX, elevY - lowerColStub, 'C-MAIN');
      dxf.line(cursorX + cw, jointBotY, cursorX + cw, elevY - lowerColStub, 'C-MAIN');
      dxf.breakLineH(cursorX, cursorX + cw, elevY - lowerColStub, 'C-MAIN', s);
      // Exterior left face stays continuous through joint
      if (i === 0) {
        dxf.line(cursorX, jointBotY, cursorX, beamTopY, 'C-MAIN');
      }
      cursorX += cw;
    }

    spanStarts.push(cursorX);
    const sp = spans[i];
    const spBotY = beamTopY - sp.h;

    // Subtle secondary-beam framing markers within this column-to-column bay
    for (const offCm of sp.secondaryBeamOffsetsCm || []) {
      const sbW = 30;
      const sbH = Math.round(sp.h * 0.72);
      dxf.rect(cursorX + offCm - sbW / 2, beamTopY - sbH, sbW, sbH, 'C-4');
      dxf.text(cursorX + offCm, beamTopY - sbH - 7 * s, 4.6 * s, 'SB', 'C-4', 'center');
    }

    // Stirrups in this span (2h plastic hinge confinement strictly at column faces)
    const effEndCm = Math.min(sp.endZoneLengthCm, Math.floor(sp.lengthCm * 0.45));
    const midCm = Math.max(0, sp.lengthCm - effEndCm * 2);
    const sEnd = sp.stirrupSpacingEndCm;
    const sMid = sp.stirrupSpacingMidCm;
    const yTopSt = beamTopY - params.cover - sp.stirrupBar.db;
    const yBotSt = spBotY + params.cover + sp.stirrupBar.db;
    for (let x = 5; x <= effEndCm; x += sEnd) {
      dxf.line(cursorX + x, yBotSt, cursorX + x, yTopSt, 'C-6');
    }
    for (let x = effEndCm + sMid; x < sp.lengthCm - effEndCm; x += sMid) {
      dxf.line(cursorX + x, yBotSt, cursorX + x, yTopSt, 'C-6');
    }
    for (let x = sp.lengthCm - effEndCm; x <= sp.lengthCm - 5; x += sEnd) {
      dxf.line(cursorX + x, yBotSt, cursorX + x, yTopSt, 'C-6');
    }

    // Bottom positive extra bar
    dxf.line(cursorX + sp.lengthCm * 0.14, yBotSt + 6, cursorX + sp.lengthCm * 0.86, yBotSt + 6, 'C-6');
    if (sp.h > 90) {
      dxf.line(
        cursorX - (supports[i] ? Math.min(colWidths[i] * 0.35, 15) : 0),
        spBotY + sp.h / 2,
        cursorX + sp.lengthCm + (supports[i + 1] ? Math.min(colWidths[i + 1] * 0.35, 15) : 0),
        spBotY + sp.h / 2,
        'C-6'
      );
    }

    // Shear / Stirrup zone distance dims (above beam) + Span distance dim (below beam) — NO Ln
    const spanDimScale = Math.min(s * 0.85, Math.max(0.85, sp.lengthCm / 420));
    dxf.dimensionHorizontal(cursorX, cursorX + effEndCm, beamTopY, 18 * s, `${effEndCm} cm (${sp.stirrupBar.size}@${sEnd})`, spanDimScale);
    dxf.dimensionHorizontal(cursorX + effEndCm, cursorX + sp.lengthCm - effEndCm, beamTopY, 18 * s, `${midCm} cm (${sp.stirrupBar.size}@${sMid})`, spanDimScale);
    dxf.dimensionHorizontal(cursorX + sp.lengthCm - effEndCm, cursorX + sp.lengthCm, beamTopY, 18 * s, `${effEndCm} cm (${sp.stirrupBar.size}@${sEnd})`, spanDimScale);
    dxf.dimensionHorizontal(cursorX, cursorX + sp.lengthCm, spBotY, -26 * s, `${sp.lengthCm} cm`, spanDimScale);
    dxf.text(cursorX + sp.lengthCm / 2, beamTopY + 33 * s, 6.2 * s, `${sp.label} (${sp.sectionLabel})`, 'TEXT', 'center');
    cursorX += sp.lengthCm;
  }

  // Right-most exterior column drawn at exact actual width colWidths[nSpans] (cm)
  const rightColW = colWidths[nSpans];
  jointXs.push(cursorX);
  const lastBotY = beamTopY - spans[nSpans - 1].h;
  dxf.line(cursorX, beamTopY, cursorX, beamTopY + upperColStub, 'C-MAIN');
  dxf.line(cursorX + rightColW, elevY - lowerColStub, cursorX + rightColW, beamTopY + upperColStub, 'C-MAIN');
  dxf.line(cursorX, lastBotY, cursorX, elevY - lowerColStub, 'C-MAIN');
  dxf.breakLineH(cursorX, cursorX + rightColW, beamTopY + upperColStub, 'C-MAIN', s);
  dxf.breakLineH(cursorX, cursorX + rightColW, elevY - lowerColStub, 'C-MAIN', s);
  const rightRawLbl = jointLabels && jointLabels.length === nSpans + 1 ? jointLabels[nSpans] : null;
  const rightColTag = rightRawLbl ? `${rightRawLbl} (${rightColW})` : `${rightColW}cm`;
  dxf.text(cursorX + rightColW / 2, beamTopY + upperColStub + 8 * s, 7.0 * s, rightColTag, 'TEXT', 'center');

  // Unbroken Continuous Beam Top & Bottom Concrete Edges across ALL spans & interior joints
  const leftColW = colWidths[0];
  const beamStartX = originX + leftColW;
  const beamEndX = cursorX;
  dxf.line(beamStartX, beamTopY, beamEndX, beamTopY, 'C-MAIN');
  for (let i = 0; i < nSpans; i++) {
    const sp = spans[i];
    const spBotY = beamTopY - sp.h;
    const segStart = i === 0 ? beamStartX : spanStarts[i];
    const segEnd = i === nSpans - 1 ? beamEndX : spanStarts[i + 1];
    dxf.line(segStart, spBotY, segEnd, spBotY, 'C-MAIN');
    if (i < nSpans - 1) {
      const nextBotY = beamTopY - spans[i + 1].h;
      if (Math.abs(nextBotY - spBotY) > 0.5) {
        dxf.line(segEnd, spBotY, segEnd, nextBotY, 'C-MAIN');
      }
    }
  }

  // Total continuous span distance (NO Ln) + Left beam depth dimension
  dxf.dimensionHorizontal(beamStartX, beamEndX, elevY, -56 * s, `${totalL} cm`, s);
  dxf.dimensionVertical(beamTopY - spans[0].h, beamTopY, originX, -18 * s, `h=${spans[0].h}`, Math.min(1.4, s));

  const leftHookX = originX + Math.min(leftColW * 0.3, 8);
  const rightHookX = cursorX + rightColW - Math.min(rightColW * 0.3, 8);
  const yTop = beamTopY - params.cover - activeDesign.stirrupBar.db - activeDesign.zones.left.topBar.db / 2;
  const minH = Math.min(...spans.map((sp) => sp.h));
  const yBot = beamTopY - minH + params.cover + activeDesign.stirrupBar.db + activeDesign.zones.mid.botBar.db / 2;
  const hookDrop = Math.min(minH * 0.65, 38);

  // Unbroken continuous Top & Bottom longitudinal bars across ALL interior supports
  dxf.line(leftHookX, yTop, rightHookX, yTop, 'C-6');
  dxf.line(leftHookX, yTop, leftHookX, yTop - hookDrop, 'C-6');
  dxf.line(rightHookX, yTop, rightHookX, yTop - hookDrop, 'C-6');

  dxf.line(leftHookX, yBot, rightHookX, yBot, 'C-6');
  dxf.line(leftHookX, yBot, leftHookX, yBot + hookDrop, 'C-6');
  dxf.line(rightHookX, yBot, rightHookX, yBot + hookDrop, 'C-6');

  // Interior column continuous -As bars (0.30 span into both adjacent spans, only at real column supports)
  for (let i = 0; i < nSpans - 1; i++) {
    if (!supports[i + 1]) continue;
    const leftStart = spanStarts[i] + spans[i].lengthCm * 0.7;
    const rightEnd = spanStarts[i + 1] + spans[i + 1].lengthCm * 0.3;
    dxf.line(leftStart, yTop - 7, rightEnd, yTop - 7, 'C-6');
  }

  return sheetH;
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
  allBeamDesigns?: BeamRebarDesignResult[];
  storyOrder?: string[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
}

export function generateSingleMemberDxf(
  design: RebarDesignResult,
  params: ConcreteDesignParams,
  continuousSpans?: BeamRebarDesignResult[],
  options?: SingleMemberDxfOptions
): string {
  const dxf = new DxfBuilder();
  if (design.kind === 'beam') {
    if (options?.mode === 'sections') {
      const targetBeams =
        options.allBeamDesigns && options.allBeamDesigns.length > 0
          ? options.allBeamDesigns
          : continuousSpans && continuousSpans.length >= 2
          ? continuousSpans
          : [design];
      appendConsolidatedBeamSectionsSheets(dxf, targetBeams, params, 0, 0, options.storyOrder);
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
        options?.continuousJointWidthsCm
      );
    } else {
      appendBeamDrawing(
        dxf,
        design,
        params,
        0,
        0,
        options?.continuousJointLabels,
        options?.continuousJointWidthsCm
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
