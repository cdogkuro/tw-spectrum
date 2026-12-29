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

export interface BeamCrossSectionBarLayout {
  /** Top Layer 1 bar X coordinates in section cm (0..b) */
  top1Xs: number[];
  /** Top Layer 2 bar X coordinates in section cm (0..b), vertically aligned with Top Layer 1 */
  top2Xs: number[];
  /** Bottom Layer 1 bar X coordinates in section cm (0..b), vertically aligned with Top Layer 1 */
  bot1Xs: number[];
  /** Bottom Layer 2 bar X coordinates in section cm (0..b), vertically aligned with Bottom Layer 1 */
  bot2Xs: number[];
  /** Bar Y coordinates in canonical Y-up section cm (0..h) */
  yTop1: number;
  yTop2: number;
  yBot1: number;
  yBot2: number;
  /** Exact vertical X coordinates for interior beam crossties (strictly vertical, never slanted) */
  tiedColumnXs: number[];
}

export interface BeamCrossSectionSteelGeometry {
  /** Bottom U-shaped seismic stirrup with dual 135° hooks at top corners */
  uStirrup: SectionPrimitive[];
  /** Top seismic cap tie closing the U-stirrup (135° hook on left, 90° hook on right) */
  capTie: SectionPrimitive[];
  /** Interior vertical crossties (strictly vertical, 135°/90° alternating) and horizontal waist-bar crosstie (h > 90cm) */
  crossties: SectionPrimitive[];
  /** Shared aligned longitudinal bar coordinates matching the rendered stirrups & vertical crossties */
  barLayout: BeamCrossSectionBarLayout;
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
  /** §25.3.2 corner bar inward inset δ_bend (cm) */
  bendInsetCm: number;
  /** Corner-to-corner center distance L_ctc along the face (cm) */
  ctcSpanCm: number;
  /** Clear spacing between adjacent longitudinal bars along the face (cm) */
  adjacentClearSpacingCm: number;
  /** Center-to-center spacing between adjacent longitudinal bars along the face (cm) */
  adjacentCtcSpacingCm: number;
  /** Center-to-center spacing when skipping one alternate bar (2 * adjacentCtc for n >= 3, else ctcSpan) (cm) */
  alternateCtcSpacingCm: number;
  /** True iff skipping alternate bars is permitted under the active code constraints */
  canSkipAlternateBar: boolean;
  /** Reason alternate-bar skipping is disallowed, when applicable */
  skipBlockedReason?: 'high_axial_or_fc' | 'clear_gt_15' | 'hx_gt_limit';
  /** Minimum interior bars that must be tied to satisfy active code rules */
  minRequiredInteriorTies: number;
  /** Minimum total legs (2 outer hoop legs + minRequiredInteriorTies) */
  minRequiredLegs: number;
  /** Optimal interior bar indices laterally supported for the provided leg count */
  supportedInteriorIndices: number[];
  /** Full sorted list of laterally supported bar indices along this face (including corners) */
  supportedIndices: number[];
  /** Maximum index gap between consecutive supported bars (<= 2 normal, === 1 when every bar required) */
  maxIndexGap: number;
  /** Maximum clear distance (cm) from any unsupported bar to its bounding supported bar along the tie */
  maxUnsupportedClearDistCm: number;
  /** Maximum center-to-center spacing hx (cm) between consecutive laterally supported bars */
  hxCm: number;
  /** True iff index gap, unsupported clear distance <= 15 cm, and hx <= maxHxCm (if set) all pass */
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
  // For 4 bars with 1 interior tie, prefer index 1 (left-of-center) matching MIDAS DShop & Taiwan CAD convention
  if (totalBarsOnFace === 4 && tieCount === 1) {
    return [1];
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
 * Pick `layer2Count` X coordinates symmetrically (outside-in) directly from `layer1Xs`
 * so every Layer-2 bar sits strictly vertically aligned with a Layer-1 bar (§25.2.2).
 */
function pickAlignedSubsetXs(layer1Xs: number[], layer2Count: number): number[] {
  const n2 = Math.round(layer2Count);
  const n1 = layer1Xs.length;
  if (n2 <= 0 || n1 <= 0) return [];
  if (n2 >= n1) {
    if (n2 === n1) return [...layer1Xs];
    const xStart = layer1Xs[0];
    const xEnd = layer1Xs[n1 - 1];
    return Array.from({ length: n2 }, (_, i) => xStart + ((xEnd - xStart) * i) / (n2 - 1));
  }
  if (n2 === 1) {
    // 單支第 2 排主筋實務上須靠旁綁紮固定於側邊箍筋（對齊外側角隅主筋）
    return [layer1Xs[0]];
  }
  const picked: number[] = [];
  const pairs = Math.floor(n2 / 2);
  for (let k = 0; k < pairs; k++) {
    picked.push(k);
    picked.push(n1 - 1 - k);
  }
  if (n2 % 2 === 1) {
    const mid = Math.floor(n1 / 2);
    if (!picked.includes(mid)) {
      picked.push(mid);
    } else {
      for (let d = 1; d < n1; d++) {
        if (mid - d >= 0 && !picked.includes(mid - d)) {
          picked.push(mid - d);
          break;
        }
        if (mid + d < n1 && !picked.includes(mid + d)) {
          picked.push(mid + d);
          break;
        }
      }
    }
  }
  picked.sort((a, b) => a - b);
  return picked.map((idx) => layer1Xs[idx]);
}

/**
 * Compute vertically aligned top/bottom Layer-1 & Layer-2 beam longitudinal bar coordinates
 * in canonical section Y-up cm space (x in [0..b], y in [0..h]):
 * - The fuller outer row (`nMax = max(nTop1, nBot1)`) defines the evenly spaced master column grid.
 * - The sparser outer row picks its bar columns directly from that master grid, prioritizing the
 *   exact interior columns that receive vertical crossties — guaranteeing EVERY top bar, bottom bar,
 *   Layer-2 bar, and vertical crosstie stays 100% vertically aligned (never slanted/crooked).
 */
export function computeAlignedBeamBarLayout(params: {
  b: number;
  h: number;
  cover: number;
  stirrupDb: number;
  zone: BeamZoneRebar;
  stirrupLegs?: number;
  inConfinementZone?: boolean;
}): BeamCrossSectionBarLayout {
  const { b, h, cover, stirrupDb, zone, stirrupLegs = 2, inConfinementZone = true } = params;
  const inset = Math.min(b * 0.22, h * 0.22, cover);
  const seatPad = 0.3;

  const dTop1 = zone.topBar.db;
  const dTop2 = (zone.topBar2 || zone.topBar).db;
  const dBot1 = zone.botBar.db;
  const dBot2 = (zone.botBar2 || zone.botBar).db;

  const rTop1 = (dTop1 / 2) * 1.05;
  const rBot1 = (dBot1 / 2) * 1.05;

  const yTop1 = h - inset - rTop1 - seatPad;
  const yTop2 = yTop1 - ((dTop1 + dTop2) / 2 + 2.5);
  const yBot1 = inset + rBot1 + seatPad;
  const yBot2 = yBot1 + ((dBot1 + dBot2) / 2 + 2.5);

  const nTop1 = Math.max(0, Math.round(zone.topLayers[0]));
  const nBot1 = Math.max(0, Math.round(zone.botLayers[0]));
  const nMax = Math.max(2, nTop1, nBot1);

  // Master column grid spans between the outer corner bar centers of the fuller row
  const rRef = nTop1 >= nBot1 ? rTop1 : rBot1;
  const xStart = inset + rRef + seatPad;
  const xEnd = b - inset - rRef - seatPad;
  const masterXs =
    nMax <= 1 || xEnd <= xStart
      ? [b / 2]
      : Array.from({ length: nMax }, (_, i) => xStart + ((xEnd - xStart) * i) / (nMax - 1));

  // Determine required vertical crosstie columns on the governing master grid (§18.6.4.2 + shear legs)
  const shearExtraTies = Math.max(0, Math.round(stirrupLegs) - 2);
  const topEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: cover,
    stirrupDbCm: stirrupDb,
    mainDbCm: dTop1,
    barCount: Math.max(2, nTop1),
  });
  const botEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: cover,
    stirrupDbCm: stirrupDb,
    mainDbCm: dBot1,
    barCount: Math.max(2, nBot1),
  });
  const maxReqInteriorTies = Math.max(topEval.minRequiredInteriorTies, botEval.minRequiredInteriorTies);
  const targetMasterTies = inConfinementZone
    ? Math.min(Math.max(0, nMax - 2), Math.max(maxReqInteriorTies, shearExtraTies))
    : Math.min(Math.max(0, nMax - 2), shearExtraTies);

  const tiedMasterIndices = pickInteriorBarIndices(nMax, targetMasterTies);

  // Select aligned column indices for a row of `count` bars directly from `[0 .. nMax - 1]`
  const selectAlignedFaceIndices = (count: number): number[] => {
    if (count <= 0) return [];
    if (count >= nMax) return Array.from({ length: nMax }, (_, i) => i);
    if (count === 1) return [Math.floor(nMax / 2)];
    if (count === 2) return [0, nMax - 1];

    const chosen = new Set<number>([0, nMax - 1]);
    const interiorNeeded = count - 2;

    // Priority 1: include the exact tied column indices so vertical crossties engage real bars at BOTH ends
    if (tiedMasterIndices.length <= interiorNeeded) {
      for (const idx of tiedMasterIndices) chosen.add(idx);
    } else if (interiorNeeded > 0) {
      for (let k = 0; k < interiorNeeded; k++) {
        const pick =
          interiorNeeded === 1
            ? tiedMasterIndices[0]
            : tiedMasterIndices[Math.round((k * (tiedMasterIndices.length - 1)) / (interiorNeeded - 1))];
        chosen.add(pick);
      }
    }

    // Priority 2: fill any remaining interior bar slots symmetrically from unused interior master columns
    const remainingPool = Array.from({ length: Math.max(0, nMax - 2) }, (_, k) => k + 1).filter(
      (idx) => !chosen.has(idx)
    );
    while (chosen.size < count && remainingPool.length > 0) {
      const remNeeded = count - chosen.size;
      if (remNeeded % 2 === 1) {
        // Pick the unused column closest to the center
        const midIdx = Math.floor(remainingPool.length / 2);
        chosen.add(remainingPool.splice(midIdx, 1)[0]);
      } else {
        // Pick balanced outer pair from remaining pool
        chosen.add(remainingPool.shift()!);
        if (chosen.size < count && remainingPool.length > 0) {
          chosen.add(remainingPool.pop()!);
        }
      }
    }

    return Array.from(chosen).sort((a, bVal) => a - bVal);
  };

  const mapFaceIndicesToXs = (indices: number[], rBar: number): number[] => {
    if (indices.length === 0) return [];
    const xFaceStart = inset + rBar + seatPad;
    const xFaceEnd = b - inset - rBar - seatPad;
    return indices.map((idx) => {
      if (indices.length >= 2 && idx === 0) return xFaceStart;
      if (indices.length >= 2 && idx === nMax - 1) return xFaceEnd;
      return masterXs[idx];
    });
  };

  const top1Indices = selectAlignedFaceIndices(nTop1);
  const bot1Indices = selectAlignedFaceIndices(nBot1);
  const top1Xs = mapFaceIndicesToXs(top1Indices, rTop1);
  const bot1Xs = mapFaceIndicesToXs(bot1Indices, rBot1);
  const top2Xs = pickAlignedSubsetXs(top1Xs, zone.topLayers[1]);
  const bot2Xs = pickAlignedSubsetXs(bot1Xs, zone.botLayers[1]);
  const tiedColumnXs = tiedMasterIndices.map((idx) => masterXs[idx]);

  return {
    top1Xs,
    top2Xs,
    bot1Xs,
    bot2Xs,
    yTop1,
    yTop2,
    yBot1,
    yBot2,
    tiedColumnXs,
  };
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
 * Taiwan 112 Concrete Code §18.3.4 / §18.4.5.2 / §25.7.2.3:
 * - Corner bars (0 and n-1) are laterally supported by outer closed hoop corners (included angle <= 135°).
 * - Normal mode (§18.4.5.2(e) & §25.7.2.3): every alternate longitudinal bar must be laterally supported
 *   (maxIndexGap <= 2), clear distance from any unsupported bar to supported bars <= 15.0 cm,
 *   and center-to-center hx <= maxHxCm (e.g. 35.0 cm in column end confinement zone lo).
 * - High-axial / high-strength mode (§18.4.5.2(f), Pu > 0.3*Ag*f'c or f'c > 700 kgf/cm²):
 *   set `requireEveryBarSupported: true` & `maxHxCm: 20.0` so EVERY perimeter longitudinal bar
 *   must be laterally supported (maxIndexGap === 1) and hx <= 20.0 cm.
 */
export function evaluateRowLateralSupport(params: {
  faceWidthCm: number;
  coverCm: number;
  stirrupDbCm: number;
  mainDbCm: number;
  barCount: number;
  providedLegs?: number;
  maxHxCm?: number;
  requireEveryBarSupported?: boolean;
}): RowLateralSupportEval {
  const {
    faceWidthCm,
    coverCm,
    stirrupDbCm,
    mainDbCm,
    barCount,
    providedLegs,
    maxHxCm,
    requireEveryBarSupported = false,
  } = params;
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
      bendInsetCm: Number(bendInset.toFixed(2)),
      ctcSpanCm: Number(ctcSpan.toFixed(2)),
      adjacentClearSpacingCm: Number(clearSpacing.toFixed(2)),
      adjacentCtcSpacingCm: Number(ctcSpan.toFixed(2)),
      alternateCtcSpacingCm: Number(ctcSpan.toFixed(2)),
      canSkipAlternateBar: !requireEveryBarSupported && clearSpacing <= 15.0 + 1e-6 && (maxHxCm === undefined || ctcSpan <= maxHxCm + 1e-6),
      skipBlockedReason: requireEveryBarSupported
        ? 'high_axial_or_fc'
        : clearSpacing > 15.0 + 1e-6
        ? 'clear_gt_15'
        : maxHxCm !== undefined && ctcSpan > maxHxCm + 1e-6
        ? 'hx_gt_limit'
        : undefined,
      minRequiredInteriorTies: 0,
      minRequiredLegs: 2,
      supportedInteriorIndices: [],
      supportedIndices: [0, 1],
      maxIndexGap: 1,
      maxUnsupportedClearDistCm: 0,
      hxCm,
      passed: maxHxCm === undefined ? true : hxCm <= maxHxCm + 1e-6,
    };
  }

  const adjacentCtc = ctcSpan / (n - 1);
  const adjacentClear = Math.max(0, adjacentCtc - mainDbCm);
  const alternateCtc = 2 * adjacentCtc;

  let skipBlockedReason: 'high_axial_or_fc' | 'clear_gt_15' | 'hx_gt_limit' | undefined;
  if (requireEveryBarSupported) {
    skipBlockedReason = 'high_axial_or_fc';
  } else if (adjacentClear > 15.0 + 1e-6) {
    skipBlockedReason = 'clear_gt_15';
  } else if (maxHxCm !== undefined && alternateCtc > maxHxCm + 1e-6) {
    skipBlockedReason = 'hx_gt_limit';
  }

  const canSkipAlternateBar = skipBlockedReason === undefined;

  // If skipping an alternate bar is allowed (<=15cm clear & 2*s_ctc <= maxHxCm & not §18.4.5.2(f)),
  // we need floor((n-2)/2) interior ties so max gap <= 2; otherwise EVERY interior bar must be tied.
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
  const allowedGap = requireEveryBarSupported ? 1 : 2;
  const passed =
    maxIndexGap <= allowedGap &&
    maxUnsupportedClearDistCm <= 15.0 + 1e-6 &&
    (maxHxCm === undefined || hxCm <= maxHxCm + 1e-6);

  return {
    barCount: n,
    bendInsetCm: Number(bendInset.toFixed(2)),
    ctcSpanCm: Number(ctcSpan.toFixed(2)),
    adjacentClearSpacingCm: Number(adjacentClear.toFixed(2)),
    adjacentCtcSpacingCm: Number(adjacentCtc.toFixed(2)),
    alternateCtcSpacingCm: Number(alternateCtc.toFixed(2)),
    canSkipAlternateBar,
    skipBlockedReason,
    minRequiredInteriorTies,
    minRequiredLegs,
    supportedInteriorIndices,
    supportedIndices: supported,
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
 * - `hook135Side === 'top'` (ALWAYS used for beams in field practice — 135° on top, 90° on bottom):
 *   - `shankSide === 'left'` (default): shank along `xM - rTie`, top 135° kicks down-right into core, bottom 90° points right.
 *   - `shankSide === 'right'`: horizontal mirror — shank along `xM + rTie`, top 135° kicks down-left into core, bottom 90° points left.
 * - `hook135Side === 'bottom'` (used for alternating column vertical crossties):
 *   shank runs along `xM + rTie`, bottom 135° kicks up-left into core, top 90° points left.
 */
export function buildVerticalCrosstie(
  xM: number,
  yB: number,
  yT: number,
  rTie: number,
  hookLen: number,
  hook135Side: 'top' | 'bottom',
  shankSide: 'left' | 'right' = 'left'
): SectionPrimitive[] {
  if (yT <= yB || rTie <= 0) return [];
  const prims: SectionPrimitive[] = [];

  if (hook135Side === 'top') {
    if (shankSide === 'right') {
      // Shank along right side of both bars (horizontal mirror — still 135° at top, 90° at bottom!)
      prims.push(makeLine(xM + rTie, yB, xM + rTie, yT));
      // Top 135° seismic hook: CCW 0° -> 135°, tail pointing (-1, -1)/sqrt(2) down-left into core
      prims.push(makeArcCCW(xM, yT, rTie, 0, 135));
      const p135 = pointOnCircle(xM, yT, rTie, 135);
      prims.push(
        makeLine(p135.x, p135.y, p135.x - hookLen * INV_SQRT2, p135.y - hookLen * INV_SQRT2)
      );
      // Bottom 90° hook: CW 0° -> 270° (CCW 270° -> 360°), tail pointing (-1, 0) straight left
      prims.push(makeArcCCW(xM, yB, rTie, 270, 360));
      prims.push(makeLine(xM, yB - rTie, xM - hookLen, yB - rTie));
    } else {
      // Shank along left side of both bars
      prims.push(makeLine(xM - rTie, yB, xM - rTie, yT));
      // Top 135° seismic hook: CW 180° -> 45° (CCW 45° -> 180°), tail pointing (+1, -1)/sqrt(2) down-right into core
      prims.push(makeArcCCW(xM, yT, rTie, 45, 180));
      const p135 = pointOnCircle(xM, yT, rTie, 45);
      prims.push(
        makeLine(p135.x, p135.y, p135.x + hookLen * INV_SQRT2, p135.y - hookLen * INV_SQRT2)
      );
      // Bottom 90° hook: CCW 180° -> 270°, tail pointing (+1, 0) straight right
      prims.push(makeArcCCW(xM, yB, rTie, 180, 270));
      prims.push(makeLine(xM, yB - rTie, xM + hookLen, yB - rTie));
    }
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

  // 3. Beam crossties: strictly vertical interior ties aligned with top & bottom bar columns (§18.6.4.2) + waist tie (h > 90cm)
  const barLayout = computeAlignedBeamBarLayout({
    b,
    h,
    cover,
    stirrupDb,
    zone,
    stirrupLegs,
    inConfinementZone,
  });

  const crossties: SectionPrimitive[] = [];
  if (barLayout.tiedColumnXs.length > 0 && cxTR > cxTL + 2 * rTopWrap) {
    const vertTieGap = Math.min(inset * 0.45, capGap + Math.max(0.38, stirrupDb * 0.32));
    const rVertTie = Math.max(rTopWrap, rBotWrap) + vertTieGap;

    const totalVertTies = barLayout.tiedColumnXs.length;
    barLayout.tiedColumnXs.forEach((xM, idx) => {
      // 實務施工規範：梁垂直繫筋一律以上端 135° 彎勾勾上層筋、下端 90° 彎勾勾下層筋；
      // 多支繫筋時左右對稱鏡像使 135° 彎勾皆向梁核心內折、90° 彎勾向內平貼下層筋。
      const shankSide: 'left' | 'right' =
        totalVertTies >= 2 && idx >= totalVertTies / 2 ? 'right' : 'left';
      crossties.push(...buildVerticalCrosstie(xM, cyB, cyT, rVertTie, hookLen, 'top', shankSide));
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

  return { uStirrup, capTie, crossties, barLayout };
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
