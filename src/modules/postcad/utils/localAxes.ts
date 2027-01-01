import { FrameDef } from '../types/structural';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface FrameLocalAxes {
  /** Midas Gen Local x: unit vector along member from Node I to Node J (Global X, Y, Z with +Z up) */
  eX: Vec3;
  /** Midas Gen Local y: unit vector along section width B = Size[1] (frame.width) */
  eY: Vec3;
  /** Midas Gen Local z: unit vector along section depth H = Size[0] (frame.depth) */
  eZ: Vec3;
  /** True when the element is vertical (parallel to Global Z) */
  isVertical: boolean;
  /** Beta angle in degrees (right-hand rotation about Local +x) */
  betaAngleDeg: number;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-12) return { x: 1, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Compute Midas Gen exact right-handed Element Local Coordinate System (eX, eY, eZ)
 * in Structural Global coordinates (+X East, +Y North, +Z Up):
 *
 * - Local x (eX): unit vector from Node I to Node J
 * - Vertical elements (columns parallel to Global Z):
 *     At Beta = 0°:
 *       eY0 = (0, +1, 0) [Global +Y, section width B = Size[1]]
 *       eZ0 = eX × eY0   [Global -X when going +Z up, Global +X when going -Z down; section depth H = Size[0]]
 * - Non-vertical elements (beams / braces / slanted columns):
 *     At Beta = 0°:
 *       eY0 = normalize((0, 0, 1) × eX)  [strictly horizontal, section width B = Size[1]]
 *       eZ0 = eX × eY0                   [in vertical plane pointing upward, section depth H = Size[0]]
 * - Beta Angle β (degrees): right-handed rotation of (eY0, eZ0) about Local +x:
 *       eY =  cos(β) * eY0 + sin(β) * eZ0
 *       eZ = -sin(β) * eY0 + cos(β) * eZ0
 */
export function computeMidasLocalAxes(
  nI: Vec3,
  nJ: Vec3,
  betaAngleDeg = 0
): FrameLocalAxes {
  const eX = normalize({ x: nJ.x - nI.x, y: nJ.y - nI.y, z: nJ.z - nI.z });
  const horizLen = Math.hypot(eX.x, eX.y);
  const isVertical = horizLen < 1e-3;

  let eY0: Vec3;
  if (isVertical) {
    eY0 = { x: 0, y: 1, z: 0 };
  } else {
    eY0 = normalize(cross({ x: 0, y: 0, z: 1 }, eX));
  }
  const eZ0 = normalize(cross(eX, eY0));

  const beta = Number.isFinite(betaAngleDeg) ? betaAngleDeg : 0;
  const rad = (beta * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  const eY: Vec3 = {
    x: c * eY0.x + s * eZ0.x,
    y: c * eY0.y + s * eZ0.y,
    z: c * eY0.z + s * eZ0.z,
  };
  const eZ: Vec3 = {
    x: -s * eY0.x + c * eZ0.x,
    y: -s * eY0.y + c * eZ0.y,
    z: -s * eY0.z + c * eZ0.z,
  };

  return { eX, eY, eZ, isVertical, betaAngleDeg: beta };
}

/**
 * Resolve column cross-section orientation in Plan SVG space (SVG +x = Global +X, SVG +y = Global -Y).
 * When a centered rectangle is drawn with SVG width = H (Local z) and SVG height = B (Local y),
 * rotating it by `svgRotateDeg` aligns its H-axis with Midas Local z and B-axis with Midas Local y.
 */
export function getColumnPlanOrientation(
  nI: Vec3,
  nJ: Vec3,
  betaAngleDeg = 0
): {
  svgRotateDeg: number;
  isHAlongGlobalX: boolean;
  axes: FrameLocalAxes;
} {
  const axes = computeMidasLocalAxes(nI, nJ, betaAngleDeg);
  // In Plan SVG, Global (dx, dy) maps to SVG (dx, -dy)
  const zHoriz = Math.hypot(axes.eZ.x, axes.eZ.y);
  const refVec = zHoriz > 1e-4 ? axes.eZ : { x: -1, y: 0, z: 0 };
  let deg = (Math.atan2(-refVec.y, refVec.x) * 180) / Math.PI;
  // Normalize into (-90, 90] since a centered rectangle is 180°-symmetric
  while (deg > 90) deg -= 180;
  while (deg <= -90) deg += 180;
  if (Math.abs(deg) < 1e-4) deg = 0;

  return {
    svgRotateDeg: Number(deg.toFixed(2)),
    isHAlongGlobalX: Math.abs(refVec.x) >= Math.abs(refVec.y),
    axes,
  };
}

/**
 * Resolve how a Midas Gen column's local axes (Local z = H = Size[0], Local y = B = Size[1])
 * map onto Global Plan X (horizontal) and Global Plan Y (vertical) in the Column Cross-Section Schedule:
 * - At Beta = 0° (or 180°):   Local z (H) -> Global X (horizontal), Local y (B) -> Global Y (vertical).
 * - At Beta = 90° (or 270°):  Local y (B) -> Global X (horizontal), Local z (H) -> Global Y (vertical).
 */
export function getColumnPlanScheduleOrientation(frame: Pick<FrameDef, 'betaAngleDeg'>): {
  betaAngleDeg: number;
  isHAlongGlobalX: boolean;
  localAxisX: 'z' | 'y';
  localAxisY: 'y' | 'z';
} {
  const beta = Number.isFinite(frame.betaAngleDeg) ? (frame.betaAngleDeg as number) : 0;
  const rad = (beta * Math.PI) / 180;
  const isHAlongGlobalX = Math.abs(Math.cos(rad)) >= Math.abs(Math.sin(rad)) - 1e-6;
  return {
    betaAngleDeg: beta,
    isHAlongGlobalX,
    localAxisX: isHAlongGlobalX ? 'z' : 'y',
    localAxisY: isHAlongGlobalX ? 'y' : 'z',
  };
}

/**
 * Project a column's cross-section (B along Local y, H along Local z, rotated by Beta Angle)
 * onto an arbitrary horizontal plan direction (ux, uy).
 * - Beta = 0°:  X-direction (1, 0) -> H; Y-direction (0, 1) -> B.
 * - Beta = 90°: X-direction (1, 0) -> B; Y-direction (0, 1) -> H.
 */
export function projectColumnWidthAlongPlanDir(
  bLocalYCm: number,
  hLocalZCm: number,
  betaAngleDeg: number,
  ux: number,
  uy: number
): number {
  const len = Math.hypot(ux, uy);
  if (len < 1e-4) return hLocalZCm;
  const nx = ux / len;
  const ny = uy / len;
  const rad = ((Number.isFinite(betaAngleDeg) ? betaAngleDeg : 0) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  // Local z unit vector in XY: (-c, -s); Local y unit vector in XY: (-s, c)
  const projAlongZ = Math.abs(nx * c + ny * s);
  const projAlongY = Math.abs(-nx * s + ny * c);
  return hLocalZCm * projAlongZ + bLocalYCm * projAlongY;
}
