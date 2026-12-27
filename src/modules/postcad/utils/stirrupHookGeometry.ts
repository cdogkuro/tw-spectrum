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

/**
 * Pick `tieCount` evenly distributed interior bar indices from `[1 .. totalBarsOnFace - 2]`.
 * Guarantees every selected crosstie engages an actual longitudinal bar.
 */
export function pickInteriorBarIndices(totalBarsOnFace: number, tieCount: number): number[] {
  const interiorCount = totalBarsOnFace - 2;
  if (tieCount <= 0 || interiorCount <= 0) return [];
  if (tieCount >= interiorCount) {
    return Array.from({ length: interiorCount }, (_, k) => k + 1);
  }
  if (tieCount === 1) {
    return [Math.floor(totalBarsOnFace / 2)];
  }
  const indices: number[] = [];
  for (let k = 0; k < tieCount; k++) {
    const idx = 1 + Math.round((k * (interiorCount - 1)) / (tieCount - 1));
    if (!indices.includes(idx)) indices.push(idx);
  }
  return indices;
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
 * Compute Taiwan 112 concrete code (§18.6.4.2) two-piece seismic beam stirrup + crossties:
 * 1. Bottom U-stirrup wrapping both bottom corner bars with 90° bends and terminating at both top corners
 *    with 135° seismic hooks pointing 45° into the confined beam core.
 * 2. Top seismic cap tie closing the stirrup across both top corner bars, with a 135° seismic hook at
 *    the top-left corner and a 90° hook at the top-right corner (cleanly offset radially outside the U-stirrup).
 * 3. Interior vertical crossties (each 135° + 90°, alternating) when `stirrupLegs >= 3`, and a horizontal
 *    waist-bar crosstie (135° + 90°) when `h > 90 cm`.
 */
export function buildBeamCrossSectionSteelGeometry(params: {
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  zone: BeamZoneRebar;
  stirrupLegs?: number;
}): BeamCrossSectionSteelGeometry {
  const { b, h, cover, stirrupDb, zone, stirrupLegs = 2 } = params;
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

  // 3. Beam crossties: vertical interior crossties when stirrupLegs >= 3 + horizontal waist tie when h > 90cm
  const crossties: SectionPrimitive[] = [];
  const nVertTies = Math.max(0, Math.round(stirrupLegs) - 2);
  if (nVertTies > 0 && cxTR > cxTL + 2 * rTopWrap) {
    const getRowXs = (count: number, rBar: number): number[] => {
      if (count <= 0) return [];
      const xStart = inset + rBar + seatPad;
      const xEnd = b - inset - rBar - seatPad;
      if (count === 1 || xEnd <= xStart) return [b / 2];
      return Array.from({ length: count }, (_, i) => xStart + ((xEnd - xStart) * i) / (count - 1));
    };

    const top1Xs = getRowXs(zone.topLayers[0], rTop1);
    const bot1Xs = getRowXs(zone.botLayers[0], rBot1);
    const topInterior = top1Xs.slice(1, -1);
    const botInterior = bot1Xs.slice(1, -1);

    // Choose target X coordinates aligned to real interior longitudinal bars whenever present
    const tieXs: number[] = [];
    for (let k = 0; k < nVertTies; k++) {
      const idealX = cxTL + ((cxTR - cxTL) * (k + 1)) / (nVertTies + 1);
      // Prefer a bar present in both top and bottom interior rows, else nearest interior bar, else idealX
      const candidates = topInterior.length > 0 ? topInterior : botInterior;
      if (candidates.length > 0) {
        let bestX: number | null = null;
        let bestScore = Infinity;
        for (const cx of candidates) {
          if (tieXs.some((used) => Math.abs(used - cx) < 1.5)) continue;
          const distIdeal = Math.abs(cx - idealX);
          const distBot =
            botInterior.length > 0
              ? Math.min(...botInterior.map((bx) => Math.abs(bx - cx)))
              : 0;
          const score = distIdeal + distBot * 0.6;
          if (score < bestScore) {
            bestScore = score;
            bestX = cx;
          }
        }
        tieXs.push(bestX !== null ? bestX : idealX);
      } else {
        tieXs.push(idealX);
      }
    }

    const vertTieGap = Math.min(inset * 0.45, capGap + Math.max(0.38, stirrupDb * 0.32));
    const rVertTie = Math.max(rTopWrap, rBotWrap) + vertTieGap;
    tieXs.sort((a, bVal) => a - bVal);
    tieXs.forEach((xM, idx) => {
      const hook135Side: 'top' | 'bottom' = idx % 2 === 0 ? 'top' : 'bottom';
      crossties.push(...buildVerticalCrosstie(xM, cyB, cyT, rVertTie, hookLen, hook135Side));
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
  if (barCoords && barCoords.length >= 4) {
    xBars = dedupeSorted(barCoords.map((p) => p.x));
    yBars = dedupeSorted(barCoords.map((p) => p.y));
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
