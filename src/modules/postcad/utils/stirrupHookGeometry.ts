import type { BeamZoneRebar, ColumnBarCoord } from './twConcreteCode';

/**
 * Canonical section-space CAD primitive (cm, Y-up: x in [0, b], y in [0, h]).
 * - `line`: straight segment from (x1, y1) to (x2, y2)
 * - `arc`: circular arc centered at (cx, cy) with radius `r`, sweeping CCW from `startDeg` to `endDeg`
 *   (matches AutoCAD DXF R12 ARC convention directly and converts cleanly to SVG <path> arcs).
 */
export type SectionPrimitive =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'arc'; cx: number; cy: number; r: number; startDeg: number; endDeg: number };

export interface BeamCrossSectionSteelGeometry {
  /** Bottom U-shaped seismic stirrup with dual 135° hooks at top corners */
  uStirrup: SectionPrimitive[];
  /** Top seismic cap tie closing the U-stirrup (135° hook on left, 90° hook on right) */
  capTie: SectionPrimitive[];
  /** Interior vertical crossties (when stirrupLegs >= 3) and horizontal waist-bar crosstie (when h > 90cm) */
  crossties: SectionPrimitive[];
}

export interface ColumnCrossSectionSteelGeometry {
  /** Outer closed seismic hoop with dual 135° hooks at top-right corner */
  outerHoop: SectionPrimitive[];
  /** Interior horizontal & vertical crossties (each with one 135° hook and one 90° hook, alternating) */
  crossties: SectionPrimitive[];
}

const DEG2RAD = Math.PI / 180;
const INV_SQRT2 = Math.SQRT1_2;

export function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function pointOnCircle(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = deg * DEG2RAD;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function makeLine(x1: number, y1: number, x2: number, y2: number): SectionPrimitive {
  return { kind: 'line', x1, y1, x2, y2 };
}

function makeArcCCW(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): SectionPrimitive {
  return {
    kind: 'arc',
    cx,
    cy,
    r,
    startDeg: normalizeDeg(startDeg),
    endDeg: normalizeDeg(endDeg),
  };
}

/**
 * Convert an array of Y-up cm SectionPrimitives into a single SVG path `d` string.
 * Maps section cm `(x, y)` (Y-up) -> SVG `(ox + x * scale, oy + (h - y) * scale)` (Y-down).
 * Because reflecting Y reverses orientation, CCW arcs in Y-up map to SVG `sweep-flag = 0`.
 */
export function primitivesToSvgPath(
  primitives: SectionPrimitive[],
  ox: number,
  oy: number,
  h: number,
  scale: number
): string {
  const parts: string[] = [];
  const fmt = (v: number) => v.toFixed(2);
  const sx = (x: number) => ox + x * scale;
  const sy = (y: number) => oy + (h - y) * scale;

  for (const p of primitives) {
    if (p.kind === 'line') {
      parts.push(`M ${fmt(sx(p.x1))} ${fmt(sy(p.y1))} L ${fmt(sx(p.x2))} ${fmt(sy(p.y2))}`);
    } else {
      const rPx = p.r * scale;
      if (rPx <= 1e-4) continue;
      const p0 = pointOnCircle(p.cx, p.cy, p.r, p.startDeg);
      const p1 = pointOnCircle(p.cx, p.cy, p.r, p.endDeg);
      const sweepDeg = normalizeDeg(p.endDeg - p.startDeg);
      const largeArc = sweepDeg > 180 ? 1 : 0;
      parts.push(
        `M ${fmt(sx(p0.x))} ${fmt(sy(p0.y))} A ${fmt(rPx)} ${fmt(rPx)} 0 ${largeArc} 0 ${fmt(sx(p1.x))} ${fmt(sy(p1.y))}`
      );
    }
  }
  return parts.join(' ');
}

export interface RowLateralSupportEval {
  barCount: number;
  /** Clear spacing between adjacent longitudinal bars along the face (cm) */
  adjacentClearSpacingCm: number;
  /** Center-to-center spacing between adjacent longitudinal bars along the face (cm) */
  adjacentCtcSpacingCm: number;
  /** Minimum interior bars that must be tied to satisfy alternate-bar + <=15cm clear (+ optional maxHxCm) */
  minRequiredInteriorTies: number;
  /** Minimum total legs (2 outer hoop legs + minRequiredInteriorTies) */
  minRequiredLegs: number;
  /** Optimal interior bar indices laterally supported for the provided leg count */
  supportedInteriorIndices: number[];
  /** Maximum index gap between consecutive supported bars (<= 2 satisfies every-alternate-bar rule) */
  maxIndexGap: number;
  /** Maximum clear distance (cm) from any unsupported bar to its bounding supported bar along the tie */
  maxUnsupportedClearDistCm: number;
  /** Maximum center-to-center spacing hx (cm) between consecutive laterally supported bars */
  hxCm: number;
  /** True iff every-alternate-bar (gap <= 2), unsupported clear distance <= 15 cm, and hx <= maxHxCm (if set) */
  passed: boolean;
}

/**
 * Pick `tieCount` evenly distributed interior bar indices from `[1 .. totalBarsOnFace - 2]`
 * dividing the full face `[0 .. totalBarsOnFace - 1]` into `tieCount + 1` equal intervals.
 * Guarantees:
 * - Every selected crosstie engages an actual longitudinal bar.
 * - Whenever `tieCount >= floor((totalBarsOnFace - 2) / 2)`, maximum index gap between supported
 *   bars is strictly <= 2 (no two consecutive unsupported bars — satisfies every-alternate-bar rule).
 *   Examples: n=4,k=1 -> [2]; n=5,k=1 -> [2]; n=6,k=2 -> [2,3]; n=7,k=2 -> [2,4]; n=8,k=3 -> [2,4,5].
 */
export function pickInteriorBarIndices(totalBarsOnFace: number, tieCount: number): number[] {
  const interiorCount = totalBarsOnFace - 2;
  if (tieCount <= 0 || interiorCount <= 0) return [];
  if (tieCount >= interiorCount) {
    return Array.from({ length: interiorCount }, (_, k) => k + 1);
  }
  const indices: number[] = [];
  for (let k = 0; k < tieCount; k++) {
    const raw = Math.round(((k + 1) * (totalBarsOnFace - 1)) / (tieCount + 1));
    const clamped = Math.max(1, Math.min(totalBarsOnFace - 2, raw));
    if (!indices.includes(clamped)) indices.push(clamped);
  }
  return indices;
}

/**
 * 規範 §25.3.2（表 25.3.2）箍筋與繫筋之最小內彎半徑 r_i：
 * - D10～D16（#3～#5）：內彎直徑 4*d_st → r_i = 2*d_st
 * - D19～D25（#6～#8）：內彎直徑 6*d_st → r_i = 3*d_st
 */
export function calcStirrupInsideBendRadiusCm(stirrupDbCm: number): number {
  const dst = Math.max(0, stirrupDbCm);
  return dst <= 1.65 ? 2 * dst : 3 * dst;
}

/**
 * 角隅主筋受箍筋 90° 轉角內彎半徑 r_i（§25.3.2）擠壓產生之單側內縮量 δ_bend (cm)：
 * 當主筋半徑 r_b = d_b / 2 < r_i 時，角隅主筋緊貼內彎圓弧 45° 對角處，其圓心相對直段內緣內縮：
 *   δ_bend = (1 - 1/√2) * (r_i - r_b) ≈ 0.2929 * (r_i - r_b)
 * 每側可用寬度扣除 (cover + d_st + δ_bend)，使單排上限與淨間距計算更保守精確。
 */
export function calcStirrupCornerBarInsetCm(stirrupDbCm: number, mainDbCm: number): number {
  const ri = calcStirrupInsideBendRadiusCm(stirrupDbCm);
  const rb = Math.max(0, mainDbCm) / 2;
  if (rb >= ri) return 0;
  return Number(((1 - INV_SQRT2) * (ri - rb)).toFixed(3));
}

/**
 * Evaluate lateral support compliance along a single perimeter face of a beam or column per
 * Taiwan 112 Concrete Code §18.6.4.2 / §18.7.5.2 / §25.7.2.3:
 * - Corner bars (0 and n-1) are laterally supported by outer closed hoop corners (included angle <= 135°).
 * - Every alternate longitudinal bar must be laterally supported by a closed hoop corner (<= 135°)
 *   or crosstie hook (maxIndexGap <= 2).
 * - Clear distance from any unsupported longitudinal bar to a laterally supported bar <= 15.0 cm.
 * - Optional center-to-center spacing hx between laterally supported bars <= maxHxCm (e.g. 35.0 cm for columns).
 */
export function evaluateRowLateralSupport(params: {
  faceWidthCm: number;
  coverCm: number;
  stirrupDbCm: number;
  mainDbCm: number;
  barCount: number;
  providedLegs?: number;
  maxHxCm?: number;
}): RowLateralSupportEval {
  const { faceWidthCm, coverCm, stirrupDbCm, mainDbCm, barCount, providedLegs, maxHxCm } = params;
  const n = Math.max(2, Math.round(barCount));
  const bendInset = calcStirrupCornerBarInsetCm(stirrupDbCm, mainDbCm);
  const ctcSpan = Math.max(
    0,
    faceWidthCm - 2 * (coverCm + stirrupDbCm + bendInset + mainDbCm / 2)
  );

  if (n <= 2) {
    const clearSpacing = Math.max(0, ctcSpan - mainDbCm);
    const hxCm = Number(ctcSpan.toFixed(2));
    return {
      barCount: n,
      adjacentClearSpacingCm: Number(clearSpacing.toFixed(2)),
      adjacentCtcSpacingCm: Number(ctcSpan.toFixed(2)),
      minRequiredInteriorTies: 0,
      minRequiredLegs: 2,
      supportedInteriorIndices: [],
      maxIndexGap: 1,
      maxUnsupportedClearDistCm: 0,
      hxCm,
      passed: maxHxCm === undefined ? true : hxCm <= maxHxCm + 1e-6,
    };
  }

  const adjacentCtc = ctcSpan / (n - 1);
  const adjacentClear = Math.max(0, adjacentCtc - mainDbCm);
  const canSkipAlternateBar =
    adjacentClear <= 15.0 + 1e-6 &&
    (maxHxCm === undefined || 2 * adjacentCtc <= maxHxCm + 1e-6);

  // If skipping a bar keeps unsupported clear distance <= 15 cm (and 2*step <= maxHxCm),
  // we need floor((n-2)/2) interior ties so max gap <= 2; otherwise every interior bar must be tied.
  const minRequiredInteriorTies = canSkipAlternateBar ? Math.floor((n - 2) / 2) : n - 2;
  const minRequiredLegs = 2 + minRequiredInteriorTies;

  const actualTies =
    providedLegs !== undefined
      ? Math.max(0, Math.min(n - 2, Math.round(providedLegs) - 2))
      : minRequiredInteriorTies;

  const supportedInteriorIndices = pickInteriorBarIndices(n, actualTies);
  const supported = [0, ...supportedInteriorIndices, n - 1];

  let maxIndexGap = 1;
  let maxUnsupportedClear = 0;
  for (let m = 0; m < supported.length - 1; m++) {
    const a = supported[m];
    const bIdx = supported[m + 1];
    const gap = bIdx - a;
    if (gap > maxIndexGap) maxIndexGap = gap;
    if (gap > 1) {
      // Check every unsupported bar u strictly between supported[m] and supported[m+1]
      for (let u = a + 1; u < bIdx; u++) {
        const distLeft = Math.max(0, (u - a) * adjacentCtc - mainDbCm);
        const distRight = Math.max(0, (bIdx - u) * adjacentCtc - mainDbCm);
        // When gap === 2, distLeft === distRight === adjacentClear.
        // When gap >= 3, at least one side exceeds 1 spacing (and maxIndexGap > 2 also fails).
        const worstSide = Math.max(distLeft, distRight);
        if (worstSide > maxUnsupportedClear) maxUnsupportedClear = worstSide;
      }
    }
  }

  const hxCm = Number((maxIndexGap * adjacentCtc).toFixed(2));
  const maxUnsupportedClearDistCm = Number(maxUnsupportedClear.toFixed(2));
  const passed =
    maxIndexGap <= 2 &&
    maxUnsupportedClearDistCm <= 15.0 + 1e-6 &&
    (maxHxCm === undefined || hxCm <= maxHxCm + 1e-6);

  return {
    barCount: n,
    adjacentClearSpacingCm: Number(adjacentClear.toFixed(2)),
    adjacentCtcSpacingCm: Number(adjacentCtc.toFixed(2)),
    minRequiredInteriorTies,
    minRequiredLegs,
    supportedInteriorIndices,
    maxIndexGap,
    maxUnsupportedClearDistCm,
    hxCm,
    passed,
  };
}

/**
 * Build a standard seismic horizontal crosstie tying Left bar `(xL, yM)` and Right bar `(xR, yM)`:
 * - `hook135Side === 'left'`: shank runs along top (`yM + rTie`), left end wraps CCW 135° down-right into core,
 *   right end wraps CW 90° straight down along the outside of the right bar.
 * - `hook135Side === 'right'`: shank runs along bottom (`yM - rTie`), right end wraps CCW 135° up-left into core,
 *   left end wraps CW 90° straight up along the outside of the left bar.
 */
export function buildHorizontalCrosstie(
  xL: number,
  xR: number,
  yM: number,
  rTie: number,
  hookLen: number,
  hook135Side: 'left' | 'right'
): SectionPrimitive[] {
  if (xR <= xL || rTie <= 0) return [];
  const prims: SectionPrimitive[] = [];

  if (hook135Side === 'left') {
    // Shank along top of both bars
    prims.push(makeLine(xL, yM + rTie, xR, yM + rTie));
    // Left 135° seismic hook: CCW 90° -> 225°, tail pointing (+1, -1)/sqrt(2) into core
    prims.push(makeArcCCW(xL, yM, rTie, 90, 225));
    const p135 = pointOnCircle(xL, yM, rTie, 225);
    prims.push(
      makeLine(p135.x, p135.y, p135.x + hookLen * INV_SQRT2, p135.y - hookLen * INV_SQRT2)
    );
    // Right 90° hook: CW 90° -> 0° (CCW 0° -> 90°), tail pointing (0, -1) straight down
    prims.push(makeArcCCW(xR, yM, rTie, 0, 90));
    prims.push(makeLine(xR + rTie, yM, xR + rTie, yM - hookLen));
  } else {
    // Shank along bottom of both bars
    prims.push(makeLine(xL, yM - rTie, xR, yM - rTie));
    // Right 135° seismic hook: CCW 270° -> 45°, tail pointing (-1, +1)/sqrt(2) into core
    prims.push(makeArcCCW(xR, yM, rTie, 270, 45));
    const p135 = pointOnCircle(xR, yM, rTie, 45);
    prims.push(
      makeLine(p135.x, p135.y, p135.x - hookLen * INV_SQRT2, p135.y + hookLen * INV_SQRT2)
    );
    // Left 90° hook: CW 270° -> 180° (CCW 180° -> 270°), tail pointing (0, +1) straight up
    prims.push(makeArcCCW(xL, yM, rTie, 180, 270));
    prims.push(makeLine(xL - rTie, yM, xL - rTie, yM + hookLen));
  }

  return prims;
}

/**
 * Build a standard seismic vertical crosstie tying Bottom bar `(xM, yB)` and Top bar `(xM, yT)`:
 * - `hook135Side === 'top'`: shank runs along left (`xM - rTie`), top end wraps CW 135° down-right into core,
 *   bottom end wraps CCW 90° straight right along the outside of the bottom bar.
 * - `hook135Side === 'bottom'`: shank runs along right (`xM + rTie`), bottom end wraps CW 135° up-left into core,
 *   top end wraps CCW 90° straight left along the outside of the top bar.
 */
export function buildVerticalCrosstie(
  xM: number,
  yB: number,
  yT: number,
  rTie: number,
  hookLen: number,
  hook135Side: 'top' | 'bottom'
): SectionPrimitive[] {
  if (yT <= yB || rTie <= 0) return [];
  const prims: SectionPrimitive[] = [];

  if (hook135Side === 'top') {
    // Shank along left side of both bars
    prims.push(makeLine(xM - rTie, yB, xM - rTie, yT));
    // Top 135° seismic hook: CW 180° -> 45° (CCW 45° -> 180°), tail pointing (+1, -1)/sqrt(2) into core
    prims.push(makeArcCCW(xM, yT, rTie, 45, 180));
    const p135 = pointOnCircle(xM, yT, rTie, 45);
    prims.push(
      makeLine(p135.x, p135.y, p135.x + hookLen * INV_SQRT2, p135.y - hookLen * INV_SQRT2)
    );
    // Bottom 90° hook: CCW 180° -> 270°, tail pointing (+1, 0) straight right
    prims.push(makeArcCCW(xM, yB, rTie, 180, 270));
    prims.push(makeLine(xM, yB - rTie, xM + hookLen, yB - rTie));
  } else {
    // Shank along right side of both bars
    prims.push(makeLine(xM + rTie, yB, xM + rTie, yT));
    // Bottom 135° seismic hook: CW 0° -> 225° (CCW 225° -> 360°), tail pointing (-1, +1)/sqrt(2) into core
    prims.push(makeArcCCW(xM, yB, rTie, 225, 360));
    const p135 = pointOnCircle(xM, yB, rTie, 225);
    prims.push(
      makeLine(p135.x, p135.y, p135.x - hookLen * INV_SQRT2, p135.y + hookLen * INV_SQRT2)
    );
    // Top 90° hook: CCW 0° -> 90°, tail pointing (-1, 0) straight left
    prims.push(makeArcCCW(xM, yT, rTie, 0, 90));
    prims.push(makeLine(xM, yT + rTie, xM - hookLen, yT + rTie));
  }

  return prims;
}

/**
 * Build a general seismic crosstie engaging a bottom longitudinal bar `(xB, yB)` and a top
 * longitudinal bar `(xT, yT)`. When `xB === xT`, produces an exact vertical crosstie; when
 * top and bottom row bar counts differ (e.g. 4 top bars vs 3 bottom bars), produces a clean
 * tangent slightly-inclined crosstie engaging real longitudinal bars at BOTH ends (no floating hooks).
 */
export function buildSpanningVerticalCrosstie(
  xB: number,
  yB: number,
  xT: number,
  yT: number,
  rTie: number,
  hookLen: number,
  hook135Side: 'top' | 'bottom'
): SectionPrimitive[] {
  if (yT <= yB || rTie <= 0) return [];
  if (Math.abs(xT - xB) < 0.05) {
    return buildVerticalCrosstie((xB + xT) / 2, yB, yT, rTie, hookLen, hook135Side);
  }

  const dx = xT - xB;
  const dy = yT - yB;
  const alphaDeg = Math.atan2(dy, dx) * (180 / Math.PI); // ~90 deg
  const prims: SectionPrimitive[] = [];

  if (hook135Side === 'top') {
    // Shank runs tangent along left side of both bar circles
    const tDeg = alphaDeg + 90;
    const pB = pointOnCircle(xB, yB, rTie, tDeg);
    const pT = pointOnCircle(xT, yT, rTie, tDeg);
    prims.push(makeLine(pB.x, pB.y, pT.x, pT.y));

    // Top 135° seismic hook: wraps CW 135° from tDeg -> tDeg - 135, kicking inward into confined core
    const topEndDeg = tDeg - 135;
    prims.push(makeArcCCW(xT, yT, rTie, topEndDeg, tDeg));
    const p135 = pointOnCircle(xT, yT, rTie, topEndDeg);
    const tail135Rad = (topEndDeg - 90) * DEG2RAD;
    prims.push(
      makeLine(
        p135.x,
        p135.y,
        p135.x + hookLen * Math.cos(tail135Rad),
        p135.y + hookLen * Math.sin(tail135Rad)
      )
    );

    // Bottom 90° hook: wraps CCW 90° from tDeg -> tDeg + 90
    const botEndDeg = tDeg + 90;
    prims.push(makeArcCCW(xB, yB, rTie, tDeg, botEndDeg));
    const p90 = pointOnCircle(xB, yB, rTie, botEndDeg);
    const tail90Rad = (botEndDeg + 90) * DEG2RAD;
    prims.push(
      makeLine(
        p90.x,
        p90.y,
        p90.x + hookLen * Math.cos(tail90Rad),
        p90.y + hookLen * Math.sin(tail90Rad)
      )
    );
  } else {
    // Shank runs tangent along right side of both bar circles
    const tDeg = alphaDeg - 90;
    const pB = pointOnCircle(xB, yB, rTie, tDeg);
    const pT = pointOnCircle(xT, yT, rTie, tDeg);
    prims.push(makeLine(pB.x, pB.y, pT.x, pT.y));

    // Bottom 135° seismic hook: wraps CW 135° from tDeg -> tDeg - 135, kicking inward into confined core
    const botEndDeg = tDeg - 135;
    prims.push(makeArcCCW(xB, yB, rTie, botEndDeg, tDeg));
    const p135 = pointOnCircle(xB, yB, rTie, botEndDeg);
    const tail135Rad = (botEndDeg - 90) * DEG2RAD;
    prims.push(
      makeLine(
        p135.x,
        p135.y,
        p135.x + hookLen * Math.cos(tail135Rad),
        p135.y + hookLen * Math.sin(tail135Rad)
      )
    );

    // Top 90° hook: wraps CCW 90° from tDeg -> tDeg + 90
    const topEndDeg = tDeg + 90;
    prims.push(makeArcCCW(xT, yT, rTie, tDeg, topEndDeg));
    const p90 = pointOnCircle(xT, yT, rTie, topEndDeg);
    const tail90Rad = (topEndDeg + 90) * DEG2RAD;
    prims.push(
      makeLine(
        p90.x,
        p90.y,
        p90.x + hookLen * Math.cos(tail90Rad),
        p90.y + hookLen * Math.sin(tail90Rad)
      )
    );
  }

  return prims;
}

/**
 * Compute Taiwan 112 concrete code (§18.6.4.2) two-piece seismic beam stirrup + crossties:
 * 1. Bottom U-stirrup wrapping both bottom corner bars with 90° bends and terminating at both top corners
 *    with 135° seismic hooks pointing 45° into the confined beam core.
 * 2. Top seismic cap tie closing the stirrup across both top corner bars, with a 135° seismic hook at
 *    the top-left corner and a 90° hook at the top-right corner (cleanly offset radially outside the U-stirrup).
 * 3. Interior crossties (each 135° + 90°, alternating) inside the 2h confinement zone guaranteeing
 *    every corner & alternate longitudinal bar is laterally supported (included angle <= 135°) and no
 *    unsupported bar exceeds 15 cm clear from a supported bar — always engaging real top & bottom bars
 *    (never floating in empty concrete) — plus a horizontal waist-bar crosstie when `h > 90 cm`.
 */
export function buildBeamCrossSectionSteelGeometry(params: {
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  zone: BeamZoneRebar;
  stirrupLegs?: number;
  /** True for sections within the 2h end confinement zone (default true); false for unconfined midspan */
  inConfinementZone?: boolean;
}): BeamCrossSectionSteelGeometry {
  const { b, h, cover, stirrupDb, zone, stirrupLegs = 2, inConfinementZone = true } = params;
  const inset = Math.min(b * 0.22, h * 0.22, cover);
  const innerW = Math.max(4, b - inset * 2);
  const innerH = Math.max(4, h - inset * 2);

  const rTop1 = (zone.topBar.db / 2) * 1.05;
  const rBot1 = (zone.botBar.db / 2) * 1.05;
  const seatPad = 0.3;

  // Bend radii match the exact corner longitudinal bar centers drawn by beam section renderers
  const rTopWrap = Math.min(innerW * 0.22, innerH * 0.22, rTop1 + seatPad);
  const rBotWrap = Math.min(innerW * 0.22, innerH * 0.22, rBot1 + seatPad);

  const cxTL = inset + rTopWrap;
  const cxTR = b - inset - rTopWrap;
  const cyT = h - inset - rTopWrap;

  const cxBL = inset + rBotWrap;
  const cxBR = b - inset - rBotWrap;
  const cyB = inset + rBotWrap;

  // Code minimum hook extension: max(6 * db, 7.5 cm), gracefully bounded for narrow sections
  const codeHookLen = Math.max(7.5, 6 * Math.max(0.953, stirrupDb));
  const hookLen = Math.min(codeHookLen, innerW * 0.31, innerH * 0.28);

  // 1. Bottom U-shaped seismic stirrup (dual 135° hooks at top corners)
  const uStirrup: SectionPrimitive[] = [
    // Bottom horizontal leg
    makeLine(cxBL, inset, cxBR, inset),
    // Bottom-left & bottom-right 90° bends
    makeArcCCW(cxBL, cyB, rBotWrap, 180, 270),
    makeArcCCW(cxBR, cyB, rBotWrap, 270, 360),
    // Left & right vertical legs
    makeLine(inset, cyB, inset, cyT),
    makeLine(b - inset, cyB, b - inset, cyT),
    // Top-left 135° hook (CW 180° -> 90° -> 45°, kicking down-right into core)
    makeArcCCW(cxTL, cyT, rTopWrap, 45, 180),
    (() => {
      const p = pointOnCircle(cxTL, cyT, rTopWrap, 45);
      return makeLine(p.x, p.y, p.x + hookLen * INV_SQRT2, p.y - hookLen * INV_SQRT2);
    })(),
    // Top-right 135° hook (CCW 0° -> 90° -> 135°, kicking down-left into core)
    makeArcCCW(cxTR, cyT, rTopWrap, 0, 135),
    (() => {
      const p = pointOnCircle(cxTR, cyT, rTopWrap, 135);
      return makeLine(p.x, p.y, p.x - hookLen * INV_SQRT2, p.y - hookLen * INV_SQRT2);
    })(),
  ];

  // 2. Top seismic cap tie (Left = 135° hook, Right = 90° hook), radially offset outside U-stirrup for CAD clarity
  const hasTopLayer2 = zone.topLayers[1] > 0;
  const capGap = Math.max(
    0.55,
    Math.min(hasTopLayer2 ? 0.72 : 0.92, stirrupDb * (hasTopLayer2 ? 0.56 : 0.72), inset * 0.3)
  );
  const rCap = rTopWrap + capGap;
  const capTie = buildHorizontalCrosstie(cxTL, cxTR, cyT, rCap, hookLen, 'left');

  // 3. Beam crossties: interior ties engaging real top & bottom longitudinal bars per §18.6.4.2 + waist tie (h > 90cm)
  const crossties: SectionPrimitive[] = [];
  const nTop1 = Math.max(2, zone.topLayers[0]);
  const nBot1 = Math.max(2, zone.botLayers[0]);

  const getRowXs = (count: number, rBar: number): number[] => {
    if (count <= 0) return [];
    const xStart = inset + rBar + seatPad;
    const xEnd = b - inset - rBar - seatPad;
    if (count === 1 || xEnd <= xStart) return [b / 2];
    return Array.from({ length: count }, (_, i) => xStart + ((xEnd - xStart) * i) / (count - 1));
  };

  const top1Xs = getRowXs(nTop1, rTop1);
  const bot1Xs = getRowXs(nBot1, rBot1);

  const shearExtraTies = Math.max(0, Math.round(stirrupLegs) - 2);
  const topEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: cover,
    stirrupDbCm: stirrupDb,
    mainDbCm: zone.topBar.db,
    barCount: nTop1,
  });
  const botEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: cover,
    stirrupDbCm: stirrupDb,
    mainDbCm: zone.botBar.db,
    barCount: nBot1,
  });

  const targetTopTies = inConfinementZone
    ? Math.min(Math.max(0, nTop1 - 2), Math.max(topEval.minRequiredInteriorTies, shearExtraTies))
    : Math.min(Math.max(0, nTop1 - 2), shearExtraTies);
  const targetBotTies = inConfinementZone
    ? Math.min(Math.max(0, nBot1 - 2), Math.max(botEval.minRequiredInteriorTies, shearExtraTies))
    : Math.min(Math.max(0, nBot1 - 2), shearExtraTies);

  const reqTopIndices = pickInteriorBarIndices(nTop1, targetTopTies);
  const reqBotIndices = pickInteriorBarIndices(nBot1, targetBotTies);

  if ((reqTopIndices.length > 0 || reqBotIndices.length > 0) && cxTR > cxTL + 2 * rTopWrap) {
    const remTop = new Set<number>(reqTopIndices);
    const remBot = new Set<number>(reqBotIndices);
    const usedTop = new Set<number>();
    const usedBot = new Set<number>();
    const pairs: Array<{ ti: number; bi: number; xT: number; xB: number }> = [];

    // Step 1: Greedily match required top & bottom interior bars by closest horizontal alignment
    while (remTop.size > 0 && remBot.size > 0) {
      let bestPair: { ti: number; bi: number; dist: number } | null = null;
      for (const ti of remTop) {
        for (const bi of remBot) {
          const dist = Math.abs(top1Xs[ti] - bot1Xs[bi]);
          if (!bestPair || dist < bestPair.dist - 1e-6) {
            bestPair = { ti, bi, dist };
          }
        }
      }
      if (!bestPair) break;
      pairs.push({
        ti: bestPair.ti,
        bi: bestPair.bi,
        xT: top1Xs[bestPair.ti],
        xB: bot1Xs[bestPair.bi],
      });
      usedTop.add(bestPair.ti);
      usedBot.add(bestPair.bi);
      remTop.delete(bestPair.ti);
      remBot.delete(bestPair.bi);
    }

    // Step 2: Pair remaining required top interior bars to real bottom bars (preferring unused interior bars)
    for (const ti of Array.from(remTop).sort((a, bVal) => a - bVal)) {
      const xT = top1Xs[ti];
      const pickBestBot = (pool: number[]): number | null => {
        if (pool.length === 0) return null;
        let best = pool[0];
        let bestDist = Math.abs(bot1Xs[best] - xT);
        for (const bi of pool) {
          const d = Math.abs(bot1Xs[bi] - xT);
          if (d < bestDist - 1e-6) {
            bestDist = d;
            best = bi;
          }
        }
        return best;
      };
      const allBotInterior = Array.from({ length: Math.max(0, nBot1 - 2) }, (_, k) => k + 1);
      const unusedBotInterior = allBotInterior.filter((bi) => !usedBot.has(bi));
      const allBotBars = Array.from({ length: nBot1 }, (_, k) => k);
      const bi =
        pickBestBot(unusedBotInterior) ??
        pickBestBot(allBotInterior) ??
        pickBestBot(allBotBars) ??
        0;
      pairs.push({ ti, bi, xT, xB: bot1Xs[bi] });
      usedTop.add(ti);
      usedBot.add(bi);
    }

    // Step 3: Pair remaining required bottom interior bars to real top bars (preferring unused interior bars)
    for (const bi of Array.from(remBot).sort((a, bVal) => a - bVal)) {
      const xB = bot1Xs[bi];
      const pickBestTop = (pool: number[]): number | null => {
        if (pool.length === 0) return null;
        let best = pool[0];
        let bestDist = Math.abs(top1Xs[best] - xB);
        for (const ti of pool) {
          const d = Math.abs(top1Xs[ti] - xB);
          if (d < bestDist - 1e-6) {
            bestDist = d;
            best = ti;
          }
        }
        return best;
      };
      const allTopInterior = Array.from({ length: Math.max(0, nTop1 - 2) }, (_, k) => k + 1);
      const unusedTopInterior = allTopInterior.filter((ti) => !usedTop.has(ti));
      const allTopBars = Array.from({ length: nTop1 }, (_, k) => k);
      const ti =
        pickBestTop(unusedTopInterior) ??
        pickBestTop(allTopInterior) ??
        pickBestTop(allTopBars) ??
        0;
      pairs.push({ ti, bi, xT: top1Xs[ti], xB });
      usedTop.add(ti);
      usedBot.add(bi);
    }

    const vertTieGap = Math.min(inset * 0.45, capGap + Math.max(0.38, stirrupDb * 0.32));
    const rVertTie = Math.max(rTopWrap, rBotWrap) + vertTieGap;
    pairs.sort((a, bVal) => (a.xT + a.xB) / 2 - (bVal.xT + bVal.xB) / 2);

    pairs.forEach((pair, idx) => {
      const touchesLeftCorner = pair.bi === 0 || pair.ti === 0;
      const touchesRightCorner = pair.bi === nBot1 - 1 || pair.ti === nTop1 - 1;
      let hook135Side: 'top' | 'bottom' = idx % 2 === 0 ? 'top' : 'bottom';
      // Ensure hooks never protrude outside side concrete cover when anchoring to a corner bar:
      // 'top' directs all hook tails rightward/inward; 'bottom' directs all hook tails leftward/inward.
      if (touchesLeftCorner && !touchesRightCorner) hook135Side = 'top';
      else if (touchesRightCorner && !touchesLeftCorner) hook135Side = 'bottom';
      crossties.push(
        ...buildSpanningVerticalCrosstie(
          pair.xB,
          cyB,
          pair.xT,
          cyT,
          rVertTie,
          hookLen,
          hook135Side
        )
      );
    });
  }

  // Horizontal crosstie engaging waist/skin bars when h > 90 cm
  if (h > 90) {
    const rWaist = 0.75;
    const xWL = inset + rWaist + seatPad;
    const xWR = b - inset - rWaist - seatPad;
    const rWaistTie = rWaist + seatPad + capGap;
    crossties.push(...buildHorizontalCrosstie(xWL, xWR, h / 2, rWaistTie, hookLen, 'left'));
  }

  return { uStirrup, capTie, crossties };
}

/**
 * Compute Taiwan 112 concrete code (§18.7.5.2) column outer seismic hoop + interior crossties:
 * 1. Outer closed seismic hoop wrapping all 4 corner bars with 90° bends at 3 corners and
 *    dual parallel 135° seismic hooks at the top-right corner pointing 45° into the confined core.
 * 2. Interior horizontal (`legsX - 2`) and vertical (`legsY - 2`) crossties aligned exactly to the
 *    column's interior longitudinal bar coordinates (`barCoords`), each having one 135° hook and
 *    one 90° hook alternating end-for-end.
 */
export function buildColumnCrossSectionSteelGeometry(params: {
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  mainDb: number;
  nx: number;
  ny: number;
  legsX: number;
  legsY: number;
  barCoords?: ColumnBarCoord[];
}): ColumnCrossSectionSteelGeometry {
  const { b, h, cover, stirrupDb, mainDb, nx, ny, legsX, legsY, barCoords } = params;

  const inset = Math.min(b * 0.22, h * 0.22, cover + stirrupDb / 2);
  const innerW = Math.max(4, b - inset * 2);
  const innerH = Math.max(4, h - inset * 2);

  // Extract unique sorted bar center grid along X and Y (preferring actual barCoords for 100% alignment)
  const dedupeSorted = (vals: number[], tol = 0.35): number[] => {
    const sorted = [...vals].sort((a, bVal) => a - bVal);
    const out: number[] = [];
    for (const v of sorted) {
      if (out.length === 0 || Math.abs(v - out[out.length - 1]) > tol) {
        out.push(v);
      }
    }
    return out;
  };

  let xBars: number[] = [];
  let yBars: number[] = [];
  const outerCoords = barCoords ? barCoords.filter((p) => p.layer !== 2) : [];
  if (outerCoords.length >= 4) {
    xBars = dedupeSorted(outerCoords.map((p) => p.x));
    yBars = dedupeSorted(outerCoords.map((p) => p.y));
  }
  if (xBars.length < 2 || yBars.length < 2) {
    const offset = Math.min(b * 0.28, h * 0.28, cover + stirrupDb + mainDb / 2);
    const x0 = offset;
    const x1 = b - offset;
    const y0 = offset;
    const y1 = h - offset;
    const safeNx = Math.max(2, nx);
    const safeNy = Math.max(2, ny);
    xBars = Array.from({ length: safeNx }, (_, i) => x0 + ((x1 - x0) * i) / (safeNx - 1));
    yBars = Array.from({ length: safeNy }, (_, j) => y0 + ((y1 - y0) * j) / (safeNy - 1));
  }

  const xL = xBars[0];
  const xR = xBars[xBars.length - 1];
  const yB = yBars[0];
  const yT = yBars[yBars.length - 1];

  // Outer hoop corner bend radius aligns with corner bars: (mainDb + stirrupDb) / 2
  const rHoop = Math.max(
    0.9,
    Math.min(innerW * 0.2, innerH * 0.2, Math.max(xL - inset, (mainDb + stirrupDb) / 2))
  );

  // Re-derive hoop outer straight coordinates directly from corner bar centers + rHoop so tangency is exact
  const hx0 = Math.max(0.5, xL - rHoop);
  const hx1 = Math.min(b - 0.5, xR + rHoop);
  const hy0 = Math.max(0.5, yB - rHoop);
  const hy1 = Math.min(h - 0.5, yT + rHoop);

  const codeHookLen = Math.max(7.5, 6 * Math.max(0.953, stirrupDb));
  const hookLen = Math.min(codeHookLen, Math.min(hx1 - hx0, hy1 - hy0) * 0.32);

  // 1. Outer closed seismic hoop with dual parallel 135° hooks at top-right corner (xR, yT)
  const pTR1 = pointOnCircle(xR, yT, rHoop, 315); // bottom-right tangent of top leg's 135° wrap
  const pTR2 = pointOnCircle(xR, yT, rHoop, 135); // top-left tangent of right leg's 135° wrap

  const outerHoop: SectionPrimitive[] = [
    // Four perimeter straight legs
    makeLine(xL, hy0, xR, hy0), // bottom
    makeLine(hx0, yB, hx0, yT), // left
    makeLine(xL, hy1, xR, hy1), // top
    makeLine(hx1, yB, hx1, yT), // right
    // Three 90° closed corners (BL, BR, TL)
    makeArcCCW(xL, yB, rHoop, 180, 270),
    makeArcCCW(xR, yB, rHoop, 270, 360),
    makeArcCCW(xL, yT, rHoop, 90, 180),
    // Top-right 135° double seismic hook corner: continuous 180° wrap [315° -> 135°] + two parallel 45° core tails
    makeArcCCW(xR, yT, rHoop, 315, 135),
    makeLine(pTR1.x, pTR1.y, pTR1.x - hookLen * INV_SQRT2, pTR1.y - hookLen * INV_SQRT2),
    makeLine(pTR2.x, pTR2.y, pTR2.x - hookLen * INV_SQRT2, pTR2.y - hookLen * INV_SQRT2),
  ];

  // 2. Interior crossties (each 135° + 90°, alternating end-for-end per Taiwan 112 code §18.7.5.2)
  // Offset slightly outside outer hoop so 90° hook tails never vanish on top of the outer hoop legs
  const tieGap = Math.max(0.85, Math.min(1.25, stirrupDb * 0.92, hx0 * 0.38, hy0 * 0.38));
  const rTie = rHoop + tieGap;
  const crossties: SectionPrimitive[] = [];

  // Horizontal crossties (resisting X shear, legsX - 2 ties along Y interior bars)
  const nHorizTies = Math.max(0, Math.round(legsX) - 2);
  if (nHorizTies > 0) {
    const yIndices = pickInteriorBarIndices(yBars.length, nHorizTies);
    if (yIndices.length > 0) {
      // Order top-to-bottom so upper tie gets left-135°/right-90° (pointing down, away from top-right hoop hook)
      // and lower tie gets right-135°/left-90° (pointing up into the core)
      const descIndices = [...yIndices].reverse();
      descIndices.forEach((barIdx, k) => {
        const yM = yBars[barIdx];
        const hook135Side: 'left' | 'right' = k % 2 === 0 ? 'left' : 'right';
        crossties.push(...buildHorizontalCrosstie(xL, xR, yM, rTie, hookLen, hook135Side));
      });
    } else {
      // Fallback if legsX >= 3 was requested on a 2-bar-per-face edge case
      crossties.push(...buildHorizontalCrosstie(xL, xR, h / 2, rTie, hookLen, 'left'));
    }
  }

  // Vertical crossties (resisting Y shear, legsY - 2 ties along X interior bars)
  const nVertTies = Math.max(0, Math.round(legsY) - 2);
  if (nVertTies > 0) {
    const xIndices = pickInteriorBarIndices(xBars.length, nVertTies);
    if (xIndices.length > 0) {
      // Left-to-right: left tie gets top-135°/bottom-90° (pointing right/down-right into core),
      // right tie gets bottom-135°/top-90° (pointing up-left into core & top-left away from top-right hoop hook)
      xIndices.forEach((barIdx, k) => {
        const xM = xBars[barIdx];
        const hook135Side: 'top' | 'bottom' = k % 2 === 0 ? 'top' : 'bottom';
        crossties.push(...buildVerticalCrosstie(xM, yB, yT, rTie, hookLen, hook135Side));
      });
    } else {
      crossties.push(...buildVerticalCrosstie(b / 2, yB, yT, rTie, hookLen, 'top'));
    }
  }

  return { outerHoop, crossties };
}
