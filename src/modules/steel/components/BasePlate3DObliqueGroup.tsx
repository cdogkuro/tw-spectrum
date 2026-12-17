import React, { useMemo, useRef, useState } from 'react';
import { formatForce, formatMoment, formatStress } from '../engine/steelDesignEngine';
import type {
  SteelBasePlateInput,
  SteelBasePlateResult,
  SteelUnitSystem,
} from '../types/steel';

export type BasePlateViewMode = '2d' | '3d';

export type BasePlate3DPresetId = 'se' | 'sw' | 'ne' | 'yz' | 'top';

export interface BasePlate3DCamera {
  yawDeg: number;
  pitchDeg: number;
}

export const BASE_PLATE_3D_PRESETS: Array<{
  id: BasePlate3DPresetId;
  label: string;
  yawDeg: number;
  pitchDeg: number;
}> = [
  { id: 'se', label: '東南斜視', yawDeg: -34, pitchDeg: 24 },
  { id: 'sw', label: '西南斜視', yawDeg: 34, pitchDeg: 24 },
  { id: 'ne', label: '東北斜視', yawDeg: -146, pitchDeg: 24 },
  { id: 'yz', label: 'Y-Z 側視', yawDeg: -90, pitchDeg: 8 },
  { id: 'top', label: '高俯斜視', yawDeg: -34, pitchDeg: 52 },
];

export interface BasePlate3DObliqueProps {
  input: SteelBasePlateInput;
  result: SteelBasePlateResult;
  unit: SteelUnitSystem;
  isDark: boolean;
  camera: BasePlate3DCamera;
  onChangeCamera: (next: BasePlate3DCamera) => void;
  anchorUtils: number[];
  selectedAnchorId: string | null;
  selectedAnchorIds?: string[];
  onSelectAnchor?: (id: string | null) => void;
  interactive?: boolean;
  /** Right-pane bounds inside parent BasePlateSvg (796 x 456) */
  paneLeft?: number;
  paneTop?: number;
  paneWidth?: number;
  paneHeight?: number;
  svgHeight?: number;
  /** Compact print-ready layout when embedded inside calculation report SVG */
  reportMode?: boolean;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ProjectedPt {
  sx: number;
  sy: number;
  depth: number;
}

interface RenderFace {
  key: string;
  pts: Vec3[];
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeWidth: number;
  strokeOpacity?: number;
  strokeDasharray?: string;
  depthBias?: number;
}

const ANCHOR_STRESS_STOPS: Array<{ ratio: number; rgb: [number, number, number] }> = [
  { ratio: 0.0, rgb: [2, 132, 199] },
  { ratio: 0.15, rgb: [6, 182, 212] },
  { ratio: 0.3, rgb: [16, 185, 129] },
  { ratio: 0.45, rgb: [132, 204, 22] },
  { ratio: 0.6, rgb: [234, 179, 8] },
  { ratio: 0.75, rgb: [249, 115, 22] },
  { ratio: 0.9, rgb: [239, 68, 68] },
  { ratio: 1.0, rgb: [190, 18, 60] },
  { ratio: 1.25, rgb: [126, 34, 206] },
];

function getAnchorColor(ratio: number): string {
  const r = Math.max(0, Number.isFinite(ratio) ? ratio : 0);
  const last = ANCHOR_STRESS_STOPS[ANCHOR_STRESS_STOPS.length - 1];
  let rgb: [number, number, number] = last.rgb;
  if (r <= ANCHOR_STRESS_STOPS[0].ratio) {
    rgb = ANCHOR_STRESS_STOPS[0].rgb;
  } else if (r < last.ratio) {
    for (let i = 0; i < ANCHOR_STRESS_STOPS.length - 1; i++) {
      const a = ANCHOR_STRESS_STOPS[i];
      const b = ANCHOR_STRESS_STOPS[i + 1];
      if (r >= a.ratio && r <= b.ratio) {
        const t = (r - a.ratio) / Math.max(b.ratio - a.ratio, 1e-6);
        rgb = [
          Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
          Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
          Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
        ];
        break;
      }
    }
  }
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function sampleStressColor(
  sVal: number,
  sMin: number,
  sMax: number,
  overBearing: boolean,
  isDark: boolean
): string {
  if (Math.abs(sVal) < 1e-6) return isDark ? '#334155' : '#e2e8f0';
  if (sVal > 0) {
    const t = Math.max(0, Math.min(1, sVal / Math.max(sMax, 1e-6)));
    const stops: Array<{ t: number; rgb: [number, number, number] }> = [
      { t: 0.0, rgb: [209, 250, 229] },
      { t: 0.25, rgb: [74, 222, 128] },
      { t: 0.5, rgb: [250, 204, 21] },
      { t: 0.75, rgb: [251, 146, 60] },
      { t: 1.0, rgb: overBearing ? [185, 28, 28] : [239, 68, 68] },
    ];
    for (let i = 0; i < stops.length - 1; i++) {
      if (t >= stops[i].t && t <= stops[i + 1].t) {
        const f = (t - stops[i].t) / (stops[i + 1].t - stops[i].t);
        const r = Math.round(stops[i].rgb[0] + (stops[i + 1].rgb[0] - stops[i].rgb[0]) * f);
        const g = Math.round(stops[i].rgb[1] + (stops[i + 1].rgb[1] - stops[i].rgb[1]) * f);
        const b = Math.round(stops[i].rgb[2] + (stops[i + 1].rgb[2] - stops[i].rgb[2]) * f);
        return `rgb(${r}, ${g}, ${b})`;
      }
    }
    return overBearing ? '#b91c1c' : '#ef4444';
  }
  const t = Math.max(0, Math.min(1, sVal / Math.min(sMin, -1e-6)));
  const stops: Array<{ t: number; rgb: [number, number, number] }> = [
    { t: 0.0, rgb: [219, 234, 254] },
    { t: 0.35, rgb: [125, 211, 252] },
    { t: 0.7, rgb: [59, 130, 246] },
    { t: 1.0, rgb: [29, 78, 216] },
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i].t && t <= stops[i + 1].t) {
      const f = (t - stops[i].t) / (stops[i + 1].t - stops[i].t);
      const r = Math.round(stops[i].rgb[0] + (stops[i + 1].rgb[0] - stops[i].rgb[0]) * f);
      const g = Math.round(stops[i].rgb[1] + (stops[i + 1].rgb[1] - stops[i].rgb[1]) * f);
      const b = Math.round(stops[i].rgb[2] + (stops[i + 1].rgb[2] - stops[i].rgb[2]) * f);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return '#1d4ed8';
}

function shadeHex(baseRgb: [number, number, number], factor: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(baseRgb[0] * factor)}, ${clamp(baseRgb[1] * factor)}, ${clamp(baseRgb[2] * factor)})`;
}

function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vecNormalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-9) return { x: 0, y: 0, z: 1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Build the 6 outward-facing quads of an axis-aligned box [x0,x1]×[y0,y1]×[z0,z1] */
function makeBoxFaces(
  keyPrefix: string,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  baseRgb: [number, number, number],
  stroke: string,
  strokeWidth: number,
  fillOpacity: number,
  camDir: Vec3,
  lightDir: Vec3,
  mode: 'front' | 'back' | 'all' = 'front',
  depthBias = 0
): RenderFace[] {
  const specs: Array<{ id: string; normal: Vec3; pts: Vec3[] }> = [
    {
      id: 'top',
      normal: { x: 0, y: 0, z: 1 },
      pts: [
        { x: x0, y: y0, z: z1 },
        { x: x1, y: y0, z: z1 },
        { x: x1, y: y1, z: z1 },
        { x: x0, y: y1, z: z1 },
      ],
    },
    {
      id: 'bot',
      normal: { x: 0, y: 0, z: -1 },
      pts: [
        { x: x0, y: y1, z: z0 },
        { x: x1, y: y1, z: z0 },
        { x: x1, y: y0, z: z0 },
        { x: x0, y: y0, z: z0 },
      ],
    },
    {
      id: 'front',
      normal: { x: 0, y: -1, z: 0 },
      pts: [
        { x: x0, y: y0, z: z0 },
        { x: x1, y: y0, z: z0 },
        { x: x1, y: y0, z: z1 },
        { x: x0, y: y0, z: z1 },
      ],
    },
    {
      id: 'back',
      normal: { x: 0, y: 1, z: 0 },
      pts: [
        { x: x1, y: y1, z: z0 },
        { x: x0, y: y1, z: z0 },
        { x: x0, y: y1, z: z1 },
        { x: x1, y: y1, z: z1 },
      ],
    },
    {
      id: 'right',
      normal: { x: 1, y: 0, z: 0 },
      pts: [
        { x: x1, y: y0, z: z0 },
        { x: x1, y: y1, z: z0 },
        { x: x1, y: y1, z: z1 },
        { x: x1, y: y0, z: z1 },
      ],
    },
    {
      id: 'left',
      normal: { x: -1, y: 0, z: 0 },
      pts: [
        { x: x0, y: y1, z: z0 },
        { x: x0, y: y0, z: z0 },
        { x: x0, y: y0, z: z1 },
        { x: x0, y: y1, z: z1 },
      ],
    },
  ];

  const out: RenderFace[] = [];
  for (const f of specs) {
    const facing = vecDot(f.normal, camDir);
    if (mode === 'front' && facing <= 1e-4) continue;
    if (mode === 'back' && facing > 1e-4) continue;
    const ndl = Math.max(0, vecDot(f.normal, lightDir));
    const shade = 0.72 + 0.36 * ndl;
    out.push({
      key: `${keyPrefix}-${f.id}`,
      pts: f.pts,
      fill: shadeHex(baseRgb, shade),
      fillOpacity,
      stroke,
      strokeWidth,
      depthBias,
    });
  }
  return out;
}

/** Build a tapered frustum (e.g. beveled non-shrink cement grout pad) from bottom z0 to top z1 */
function makeFrustumFaces(
  keyPrefix: string,
  botHalfX: number,
  botHalfY: number,
  topHalfX: number,
  topHalfY: number,
  z0: number,
  z1: number,
  baseRgb: [number, number, number],
  stroke: string,
  strokeWidth: number,
  fillOpacity: number,
  camDir: Vec3,
  lightDir: Vec3
): RenderFace[] {
  const b0 = { x: -botHalfX, y: -botHalfY, z: z0 };
  const b1 = { x: botHalfX, y: -botHalfY, z: z0 };
  const b2 = { x: botHalfX, y: botHalfY, z: z0 };
  const b3 = { x: -botHalfX, y: botHalfY, z: z0 };

  const t0 = { x: -topHalfX, y: -topHalfY, z: z1 };
  const t1 = { x: topHalfX, y: -topHalfY, z: z1 };
  const t2 = { x: topHalfX, y: topHalfY, z: z1 };
  const t3 = { x: -topHalfX, y: topHalfY, z: z1 };

  const quads: Array<{ id: string; pts: Vec3[] }> = [
    { id: 'front', pts: [b0, b1, t1, t0] },
    { id: 'right', pts: [b1, b2, t2, t1] },
    { id: 'back', pts: [b2, b3, t3, t2] },
    { id: 'left', pts: [b3, b0, t0, t3] },
    { id: 'top', pts: [t0, t1, t2, t3] },
  ];

  const out: RenderFace[] = [];
  for (const q of quads) {
    const e1 = vecSub(q.pts[1], q.pts[0]);
    const e2 = vecSub(q.pts[3], q.pts[0]);
    const normal = vecNormalize(vecCross(e1, e2));
    if (vecDot(normal, camDir) <= 1e-4) continue;
    const ndl = Math.max(0, vecDot(normal, lightDir));
    const shade = 0.76 + 0.32 * ndl;
    out.push({
      key: `${keyPrefix}-${q.id}`,
      pts: q.pts,
      fill: shadeHex(baseRgb, shade),
      fillOpacity,
      stroke,
      strokeWidth,
    });
  }
  return out;
}

/** Compute Neutral Axis intersection segment inside [-N/2,N/2]×[-B/2,B/2] */
function computeNaSegment(
  N: number,
  B: number,
  c0: number,
  cx: number,
  cy: number
): { p1: { x: number; y: number }; p2: { x: number; y: number } } | null {
  const halfN = N / 2;
  const halfB = B / 2;
  const eps = 1e-6;
  const hits: Array<{ x: number; y: number }> = [];
  if (Math.abs(cy) > 1e-12) {
    const yL = -(c0 + cx * -halfN) / cy;
    if (yL >= -halfB - eps && yL <= halfB + eps) {
      hits.push({ x: -halfN, y: Math.max(-halfB, Math.min(halfB, yL)) });
    }
    const yR = -(c0 + cx * halfN) / cy;
    if (yR >= -halfB - eps && yR <= halfB + eps) {
      hits.push({ x: halfN, y: Math.max(-halfB, Math.min(halfB, yR)) });
    }
  }
  if (Math.abs(cx) > 1e-12) {
    const xB = -(c0 + cy * -halfB) / cx;
    if (xB >= -halfN - eps && xB <= halfN + eps) {
      hits.push({ x: Math.max(-halfN, Math.min(halfN, xB)), y: -halfB });
    }
    const xT = -(c0 + cy * halfB) / cx;
    if (xT >= -halfN - eps && xT <= halfN + eps) {
      hits.push({ x: Math.max(-halfN, Math.min(halfN, xT)), y: halfB });
    }
  }
  const unique: Array<{ x: number; y: number }> = [];
  for (const h of hits) {
    if (!unique.some((u) => Math.hypot(u.x - h.x, u.y - h.y) < 1e-2)) {
      unique.push(h);
    }
  }
  if (unique.length < 2) return null;
  let p1 = unique[0];
  let p2 = unique[1];
  let best = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const d = Math.hypot(unique[j].x - unique[i].x, unique[j].y - unique[i].y);
      if (d > best) {
        best = d;
        p1 = unique[i];
        p2 = unique[j];
      }
    }
  }
  return best > 1e-2 ? { p1, p2 } : null;
}

function normalizeYaw(deg: number): number {
  let y = ((deg + 180) % 360 + 360) % 360 - 180;
  if (y === -180) y = 180;
  return Math.round(y);
}

/**
 * Interactive 3D Oblique / Axonometric SVG renderer for the right half of BasePlateSvg.
 * Supports smooth pointer drag-to-orbit (mouse + iPad touch) and instant preset switching.
 */
export const BasePlate3DObliqueGroup: React.FC<BasePlate3DObliqueProps> = ({
  input,
  result,
  unit,
  isDark,
  camera,
  onChangeCamera,
  anchorUtils,
  selectedAnchorId,
  selectedAnchorIds,
  onSelectAnchor,
  interactive = true,
  paneLeft = 406,
  paneTop = 34,
  paneWidth = 388,
  paneHeight = 414,
  svgHeight = 456,
  reportMode = false,
}) => {
  const [isOrbiting, setIsOrbiting] = useState(false);
  const dragOriginRef = useRef<{
    clientX: number;
    clientY: number;
    yawDeg: number;
    pitchDeg: number;
    moved: boolean;
  } | null>(null);

  const paneCx = paneLeft + paneWidth / 2;
  const paneCy = paneTop + paneHeight / 2 + 4;

  // Theme colors matching SteelDiagrams palette
  const palette = useMemo(
    () =>
      isDark
        ? {
            bg: '#090c10',
            ink: '#f1f5f9',
            muted: '#8494a7',
            accent: '#38bdf8',
            ok: '#10b981',
            warn: '#f59e0b',
            ng: '#ef4444',
            pedRgb: [51, 65, 85] as [number, number, number],
            pedStroke: '#64748b',
            groutRgb: [217, 152, 54] as [number, number, number],
            groutStroke: '#fbbf24',
            plateRgb: [45, 76, 114] as [number, number, number],
            plateStroke: '#38bdf8',
            colRgb: [56, 102, 150] as [number, number, number],
            colStroke: '#7dd3fc',
            lugRgb: [148, 163, 184] as [number, number, number],
            lugStroke: '#e2e8f0',
          }
        : {
            bg: reportMode ? '#ffffff' : '#f8fafc',
            ink: '#0f172a',
            muted: '#64748b',
            accent: '#2563eb',
            ok: '#059669',
            warn: '#d97706',
            ng: '#dc2626',
            pedRgb: [218, 226, 236] as [number, number, number],
            pedStroke: '#64748b',
            groutRgb: [242, 198, 112] as [number, number, number],
            groutStroke: '#b45309',
            plateRgb: [186, 214, 248] as [number, number, number],
            plateStroke: '#1d4ed8',
            colRgb: [165, 202, 245] as [number, number, number],
            colStroke: '#1e40af',
            lugRgb: [148, 163, 184] as [number, number, number],
            lugStroke: '#334155',
          },
    [isDark, reportMode]
  );

  // Physical dimensions & proportional visual heights so thin grout/plate layers read crisply in 3D
  const plateN = Math.max(input.plateNMm, 1);
  const plateB = Math.max(input.plateBMm, 1);
  const pedN = Math.max(input.pedestalNMm, plateN);
  const pedB = Math.max(input.pedestalBMm, plateB);
  const pedHeightMm = Math.max(result.concreteCh17.pedestalHeightMm, 150);
  const groutMm = Math.max(
    input.groutThicknessMm ?? (result.contactSurfaceType === 'grout_above' ? 50 : 0),
    0
  );
  const baseRef = Math.max(pedN, pedB);
  const pedVisH = Math.min(Math.max(pedHeightMm, baseRef * 0.42), baseRef * 0.85);
  const hefRatio = Math.min(Math.max(input.anchorEmbedmentMm / pedHeightMm, 0.28), 0.86);
  const hefVis = pedVisH * hefRatio;

  const groutVisH = groutMm > 0 ? Math.max(groutMm, baseRef * 0.055) : 0;
  const groutBevelX =
    groutMm > 0
      ? Math.min(Math.max((result.groutNMm - plateN) / 2, 0), Math.max((pedN - plateN) / 2, 0))
      : 0;
  const groutBevelY =
    groutMm > 0
      ? Math.min(Math.max((result.groutBMm - plateB) / 2, 0), Math.max((pedB - plateB) / 2, 0))
      : 0;

  const plateVisH = Math.max(input.plateThicknessMm, baseRef * 0.048);
  const plateBotZ = groutVisH;
  const plateTopZ = plateBotZ + plateVisH;
  const colStubH = baseRef * 0.46;
  const colTopZ = plateTopZ + colStubH;
  const boltProtrudeH = Math.max(input.anchorDiaMm * 1.9, baseRef * 0.055);

  // Camera math (Right-Hand Rule: +X right, +Y back/depth, +Z up at yaw=0, pitch=0)
  const yr = (camera.yawDeg * Math.PI) / 180;
  const pr = (camera.pitchDeg * Math.PI) / 180;
  const cosY = Math.cos(yr);
  const sinY = Math.sin(yr);
  const cosP = Math.cos(pr);
  const sinP = Math.sin(pr);

  // Unit vector from origin toward camera
  const camDir: Vec3 = {
    x: -sinY * cosP,
    y: -cosY * cosP,
    z: sinP,
  };
  // Directional light anchored slightly upper-left of the current camera for consistent depth shading
  const lightDir = vecNormalize({
    x: camDir.x * 0.7 - cosY * 0.45,
    y: camDir.y * 0.7 + sinY * 0.45,
    z: Math.max(camDir.z, 0.35) + 0.65,
  });

  // Compute rock-steady scale from bounding box diagonal so orbiting doesn't zoom-pump
  const zMid = (-pedVisH + colTopZ) / 2;
  const zSpan = colTopZ + pedVisH;
  const diag3D = Math.hypot(pedN, pedB, zSpan);
  // Fit comfortably inside the right pane leaving room for title, triad, load arrows, and footer
  const rawScale =
    (reportMode
      ? Math.min(paneWidth - 44, paneHeight - 40) * 0.94
      : Math.min(paneWidth - 62, paneHeight - 96) * 0.92) / Math.max(diag3D, 1);

  // Project a 3D world point (mm) into SVG coordinates
  const project = (p: Vec3): ProjectedPt => {
    const zRel = p.z - zMid;
    const x1 = p.x * cosY - p.y * sinY;
    const y1 = p.x * sinY + p.y * cosY;
    const sx = paneCx + x1 * rawScale;
    const sy = paneCy - (zRel * cosP + y1 * sinP) * rawScale;
    // Larger depth = farther from viewer
    const depth = y1 * cosP - zRel * sinP;
    return { sx, sy, depth };
  };

  const toPointsAttr = (pts: Vec3[]) =>
    pts
      .map((p) => {
        const prj = project(p);
        return `${prj.sx.toFixed(1)},${prj.sy.toFixed(1)}`;
      })
      .join(' ');

  const faceDepth = (f: RenderFace) => {
    let sum = 0;
    for (const p of f.pts) sum += project(p).depth;
    return sum / Math.max(f.pts.length, 1) + (f.depthBias ?? 0);
  };

  // Pointer drag-to-orbit handlers (mouse + iPad touch)
  const handlePointerDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!interactive) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setIsOrbiting(true);
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      yawDeg: camera.yawDeg,
      pitchDeg: camera.pitchDeg,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const dx = e.clientX - origin.clientX;
    const dy = e.clientY - origin.clientY;
    if (Math.hypot(dx, dy) > 2.5) origin.moved = true;
    const nextYaw = normalizeYaw(origin.yawDeg + dx * 0.55);
    const nextPitch = Math.max(-10, Math.min(72, Math.round(origin.pitchDeg + dy * 0.42)));
    onChangeCamera({ yawDeg: nextYaw, pitchDeg: nextPitch });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGGElement>) => {
    if (!dragOriginRef.current) return;
    try {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    dragOriginRef.current = null;
    setIsOrbiting(false);
  };

  // 1. Concrete pedestal faces (split into back & front so anchors inside show through clearly)
  const pedBackFaces = makeBoxFaces(
    'ped-back',
    -pedN / 2,
    pedN / 2,
    -pedB / 2,
    pedB / 2,
    -pedVisH,
    0,
    palette.pedRgb,
    palette.pedStroke,
    0.85,
    isDark ? 0.2 : 0.26,
    camDir,
    lightDir,
    'back'
  ).sort((a, b) => faceDepth(b) - faceDepth(a));

  const pedFrontFaces = makeBoxFaces(
    'ped-front',
    -pedN / 2,
    pedN / 2,
    -pedB / 2,
    pedB / 2,
    -pedVisH,
    0,
    palette.pedRgb,
    palette.pedStroke,
    1.15,
    isDark ? 0.34 : 0.36,
    camDir,
    lightDir,
    'front'
  ).sort((a, b) => faceDepth(b) - faceDepth(a));

  // 2. Embedded items inside pedestal (anchors + optional shear lug), sorted back-to-front
  const anchors = result.anchors;
  const installType = result.concreteCh17.installType;
  const isHook = installType === 'cast_hook';
  const hookLenMm = Math.min(Math.max(input.anchorHookEhMm ?? input.anchorDiaMm * 4, 50), baseRef * 0.14);

  const hasShearLug = result.shearTransferMode === 'shear_lug';
  const lugVisD = hasShearLug
    ? Math.min(Math.max(input.shearLugDepthMm ?? 100, baseRef * 0.12), pedVisH * 0.72)
    : 0;
  const lugW = hasShearLug ? Math.min(Math.max(input.shearLugWidthMm ?? 260, 80), plateB * 0.82) : 0;
  const lugT = Math.max(input.plateThicknessMm, baseRef * 0.045);

  // Determine shear lug orientation perpendicular to governing shear
  const lugAlongY = Math.abs(result.vuXKN) >= Math.abs(result.vuYKN);
  const lugFaces = hasShearLug
    ? makeBoxFaces(
        'lug',
        -(lugAlongY ? lugT : lugW) / 2,
        (lugAlongY ? lugT : lugW) / 2,
        -(lugAlongY ? lugW : lugT) / 2,
        (lugAlongY ? lugW : lugT) / 2,
        -lugVisD,
        0,
        palette.lugRgb,
        palette.lugStroke,
        1.1,
        0.92,
        camDir,
        lightDir,
        'front'
      ).sort((a, b) => faceDepth(b) - faceDepth(a))
    : [];

  const embeddedAnchorsSorted = anchors
    .map((a, idx) => {
      const pMid = project({ x: a.xMm, y: a.yMm, z: -hefVis * 0.5 });
      return { a, idx, depth: pMid.depth };
    })
    .sort((u, v) => v.depth - u.depth);

  // 3. Beveled Non-Shrink Cement Grout Layer (z: 0 -> groutVisH)
  const groutFaces =
    groutMm > 0
      ? makeFrustumFaces(
          'grout',
          plateN / 2 + groutBevelX,
          plateB / 2 + groutBevelY,
          plateN / 2,
          plateB / 2,
          0,
          groutVisH,
          palette.groutRgb,
          palette.groutStroke,
          1.05,
          isDark ? 0.72 : 0.82,
          camDir,
          lightDir
        ).sort((a, b) => faceDepth(b) - faceDepth(a))
      : [];

  // 4. Steel Base Plate (z: plateBotZ -> plateTopZ)
  const plateFaces = makeBoxFaces(
    'plate',
    -plateN / 2,
    plateN / 2,
    -plateB / 2,
    plateB / 2,
    plateBotZ,
    plateTopZ,
    palette.plateRgb,
    palette.plateStroke,
    1.15,
    0.94,
    camDir,
    lightDir,
    'front'
  ).sort((a, b) => faceDepth(b) - faceDepth(a));

  // Stress grid painted on top surface of base plate (when top face is visible, i.e. camDir.z > 0)
  const c0 = result.bearingPlaneC0;
  const cx = result.bearingPlaneCx;
  const cy = result.bearingPlaneCy;
  const plateCorners = [
    { x: -plateN / 2, y: -plateB / 2 },
    { x: plateN / 2, y: -plateB / 2 },
    { x: plateN / 2, y: plateB / 2 },
    { x: -plateN / 2, y: plateB / 2 },
  ];
  const cornerVals = plateCorners.map((pt) => c0 + cx * pt.x + cy * pt.y);
  const sMin = Math.min(...cornerVals);
  const sMax = Math.max(...cornerVals);
  const hasBendingField = Math.max(Math.abs(sMin), Math.abs(sMax)) > 1e-6;
  const stressCells = useMemo(() => {
    if (!hasBendingField || camDir.z <= 0.02) return [];
    const nx = 6;
    const ny = 6;
    const dx = plateN / nx;
    const dy = plateB / ny;
    const cells: Array<{ key: string; pts: Vec3[]; fill: string }> = [];
    const over = result.bearingRatio > 1.0;
    for (let ix = 0; ix < nx; ix++) {
      const x0 = -plateN / 2 + ix * dx;
      const x1 = x0 + dx;
      const xm = (x0 + x1) / 2;
      for (let iy = 0; iy < ny; iy++) {
        const y0 = -plateB / 2 + iy * dy;
        const y1 = y0 + dy;
        const ym = (y0 + y1) / 2;
        const sv = c0 + cx * xm + cy * ym;
        cells.push({
          key: `sc-${ix}-${iy}`,
          pts: [
            { x: x0, y: y0, z: plateTopZ + 0.2 },
            { x: x1, y: y0, z: plateTopZ + 0.2 },
            { x: x1, y: y1, z: plateTopZ + 0.2 },
            { x: x0, y: y1, z: plateTopZ + 0.2 },
          ],
          fill: sampleStressColor(sv, sMin, sMax, over, isDark),
        });
      }
    }
    return cells;
  }, [hasBendingField, camDir.z, plateN, plateB, c0, cx, cy, sMin, sMax, plateTopZ, result.bearingRatio, isDark]);

  const naSeg =
    sMin < -1e-6 && sMax > 1e-6 && camDir.z > 0.02
      ? computeNaSegment(plateN, plateB, c0, cx, cy)
      : null;

  // 5. Extruded 3D Steel Column Shaft (supports RH/BH H-section, BOX, PIPE, C, L, WT + X/Y orientation)
  const colSec = result.colSection;
  const isRotY = result.columnOrientation === 'Y';
  const colFaces = useMemo(() => {
    const d = Math.min(colSec.dMm, (isRotY ? plateB : plateN) * 0.92);
    const bf = Math.min(colSec.bfMm, (isRotY ? plateN : plateB) * 0.92);
    const tf = Math.min(Math.max(colSec.tfMm, d * 0.075), d * 0.24);
    const tw = Math.min(Math.max(colSec.twMm, bf * 0.065), bf * 0.22);

    // Helper: create a box in section-local coords (u along d, v along bf) mapped into world (X,Y)
    const addLocalBox = (
      id: string,
      u0: number,
      u1: number,
      v0: number,
      v1: number,
      bias = 0
    ): RenderFace[] => {
      const x0 = isRotY ? v0 : u0;
      const x1 = isRotY ? v1 : u1;
      const y0 = isRotY ? u0 : v0;
      const y1 = isRotY ? u1 : v1;
      return makeBoxFaces(
        `col-${id}`,
        Math.min(x0, x1),
        Math.max(x0, x1),
        Math.min(y0, y1),
        Math.max(y0, y1),
        plateTopZ,
        colTopZ,
        palette.colRgb,
        palette.colStroke,
        1.1,
        0.96,
        camDir,
        lightDir,
        'front',
        bias
      );
    };

    const faces: RenderFace[] = [];
    if (colSec.category === 'PIPE') {
      const rOut = Math.min(d, bf) / 2;
      const segs = 16;
      const topRing: Vec3[] = [];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const p0b = { x: rOut * Math.cos(a0), y: rOut * Math.sin(a0), z: plateTopZ };
        const p1b = { x: rOut * Math.cos(a1), y: rOut * Math.sin(a1), z: plateTopZ };
        const p1t = { x: rOut * Math.cos(a1), y: rOut * Math.sin(a1), z: colTopZ };
        const p0t = { x: rOut * Math.cos(a0), y: rOut * Math.sin(a0), z: colTopZ };
        topRing.push(p0t);
        const am = (a0 + a1) / 2;
        const nrm = { x: Math.cos(am), y: Math.sin(am), z: 0 };
        if (vecDot(nrm, camDir) > 0) {
          const ndl = Math.max(0, vecDot(nrm, lightDir));
          faces.push({
            key: `col-pipe-${i}`,
            pts: [p0b, p1b, p1t, p0t],
            fill: shadeHex(palette.colRgb, 0.72 + 0.36 * ndl),
            fillOpacity: 0.96,
            stroke: palette.colStroke,
            strokeWidth: 0.75,
          });
        }
      }
      if (camDir.z > 0) {
        faces.push({
          key: 'col-pipe-top',
          pts: topRing,
          fill: shadeHex(palette.colRgb, 1.06),
          fillOpacity: 0.96,
          stroke: palette.colStroke,
          strokeWidth: 1.15,
          depthBias: -2,
        });
      }
    } else if (colSec.category === 'RH' || colSec.category === 'BH') {
      // Two flanges + central web
      faces.push(...addLocalBox('flange-neg', -d / 2, -d / 2 + tf, -bf / 2, bf / 2));
      faces.push(...addLocalBox('web', -d / 2 + tf, d / 2 - tf, -tw / 2, tw / 2));
      faces.push(...addLocalBox('flange-pos', d / 2 - tf, d / 2, -bf / 2, bf / 2));
    } else if (colSec.category === 'C') {
      faces.push(...addLocalBox('c-web', -d / 2, d / 2, -bf / 2, -bf / 2 + tw));
      faces.push(...addLocalBox('c-fl1', -d / 2, -d / 2 + tf, -bf / 2 + tw, bf / 2));
      faces.push(...addLocalBox('c-fl2', d / 2 - tf, d / 2, -bf / 2 + tw, bf / 2));
    } else if (colSec.category === 'L') {
      faces.push(...addLocalBox('l-leg1', -d / 2, d / 2, -bf / 2, -bf / 2 + tf));
      faces.push(...addLocalBox('l-leg2', -d / 2, -d / 2 + tf, -bf / 2 + tf, bf / 2));
    } else if (colSec.category === 'WT') {
      faces.push(...addLocalBox('wt-fl', d / 2 - tf, d / 2, -bf / 2, bf / 2));
      faces.push(...addLocalBox('wt-stem', -d / 2, d / 2 - tf, -tw / 2, tw / 2));
    } else {
      // BOX hollow tube (4 walls or outer box + inner hollow recess on top)
      faces.push(...addLocalBox('box-outer', -d / 2, d / 2, -bf / 2, bf / 2));
    }
    return faces.sort((a, b) => faceDepth(b) - faceDepth(a));
  }, [colSec, isRotY, plateN, plateB, plateTopZ, colTopZ, palette.colRgb, palette.colStroke, camDir, lightDir]);

  // BOX / PIPE inner hollow cavity polygon on column top for crisp realism
  const hollowTopPts = useMemo<Vec3[] | null>(() => {
    if (camDir.z <= 0.04) return null;
    const d = Math.min(colSec.dMm, (isRotY ? plateB : plateN) * 0.92);
    const bf = Math.min(colSec.bfMm, (isRotY ? plateN : plateB) * 0.92);
    const tf = Math.min(Math.max(colSec.tfMm, d * 0.085), d * 0.25);
    const tw = Math.min(Math.max(colSec.twMm, bf * 0.085), bf * 0.25);
    if (colSec.category === 'BOX') {
      const hx = (isRotY ? bf - 2 * tw : d - 2 * tf) / 2;
      const hy = (isRotY ? d - 2 * tf : bf - 2 * tw) / 2;
      if (hx <= 4 || hy <= 4) return null;
      return [
        { x: -hx, y: -hy, z: colTopZ + 0.3 },
        { x: hx, y: -hy, z: colTopZ + 0.3 },
        { x: hx, y: hy, z: colTopZ + 0.3 },
        { x: -hx, y: hy, z: colTopZ + 0.3 },
      ];
    }
    if (colSec.category === 'PIPE') {
      const rIn = Math.max(Math.min(d, bf) / 2 - Math.max(tf, tw), 4);
      const pts: Vec3[] = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        pts.push({ x: rIn * Math.cos(a), y: rIn * Math.sin(a), z: colTopZ + 0.3 });
      }
      return pts;
    }
    return null;
  }, [colSec, isRotY, plateN, plateB, colTopZ, camDir.z]);

  // Protruding anchors above base plate, split into behind-column vs in-front-of-column using center depth
  const colCenterDepth = project({ x: 0, y: 0, z: (plateTopZ + colTopZ) / 2 }).depth;
  const maxAnchorTension = result.anchorForces.reduce((m, af) => Math.max(m, af.tensionKN), 0);
  const peakTensionIdx =
    maxAnchorTension > 0.5
      ? result.anchorForces.findIndex((af) => Math.abs(af.tensionKN - maxAnchorTension) < 1e-3)
      : -1;

  const anchorTops = anchors
    .map((a, idx) => {
      const baseP = project({ x: a.xMm, y: a.yMm, z: plateTopZ });
      const topP = project({ x: a.xMm, y: a.yMm, z: plateTopZ + boltProtrudeH });
      const util = anchorUtils[idx] ?? 0;
      const af = result.anchorForces[idx];
      const tensKN = af?.tensionKN ?? 0;
      return { a, idx, baseP, topP, util, tensKN, depth: baseP.depth };
    })
    .sort((u, v) => v.depth - u.depth);

  const backAnchorTops = anchorTops.filter((item) => item.depth >= colCenterDepth);
  const frontAnchorTops = anchorTops.filter((item) => item.depth < colCenterDepth);

  // Live 3D Coordinate Triad (top-left of right pane)
  const triadOrigin = {
    sx: paneLeft + (reportMode ? 28 : 30),
    sy: paneTop + (reportMode ? 30 : 42),
  };
  const triadLen = 19;
  const projectUnitAxis = (v: Vec3) => {
    const x1 = v.x * cosY - v.y * sinY;
    const y1 = v.x * sinY + v.y * cosY;
    return {
      sx: triadOrigin.sx + x1 * triadLen,
      sy: triadOrigin.sy - (v.z * cosP + y1 * sinP) * triadLen,
      depth: y1 * cosP - v.z * sinP,
    };
  };
  const triadAxes = [
    { label: '+X', end: projectUnitAxis({ x: 1, y: 0, z: 0 }), color: isDark ? '#38bdf8' : '#2563eb' },
    { label: '+Y', end: projectUnitAxis({ x: 0, y: 1, z: 0 }), color: isDark ? '#34d399' : '#059669' },
    { label: '+Z', end: projectUnitAxis({ x: 0, y: 0, z: 1 }), color: isDark ? '#fbbf24' : '#d97706' },
  ].sort((a, b) => b.end.depth - a.end.depth);

  // Helper: render a protruding anchor bolt head + washer + optional tension arrow
  const selectedIdSet = new Set(
    selectedAnchorIds && selectedAnchorIds.length > 0
      ? selectedAnchorIds
      : selectedAnchorId
        ? [selectedAnchorId]
        : []
  );
  const renderAnchorTop = (item: (typeof anchorTops)[number]) => {
    const { a, idx, baseP, topP, util, tensKN } = item;
    const col = getAnchorColor(util);
    const isSel = selectedIdSet.has(a.id);
    const rodW = Math.max(2.6, Math.min(4.8, input.anchorDiaMm * rawScale * 0.85));
    const washerRx = Math.max(3.6, rodW * 1.45);
    const washerRy = Math.max(1.8, washerRx * Math.max(Math.abs(sinP), 0.35));

    // Upward red tension vector when anchor is in tension
    const hasTension = tensKN > 0.5;
    const arrowLenMm = hasTension
      ? baseRef * (0.12 + 0.16 * Math.min(tensKN / Math.max(maxAnchorTension, 1), 1))
      : 0;
    const arrowTip = hasTension
      ? project({ x: a.xMm, y: a.yMm, z: plateTopZ + boltProtrudeH + arrowLenMm })
      : null;

    return (
      <g
        key={`anc-top-${a.id}`}
        style={{ cursor: interactive ? 'pointer' : 'default' }}
        onClick={(e) => {
          if (!interactive || dragOriginRef.current?.moved) return;
          e.stopPropagation();
          onSelectAnchor?.(a.id);
        }}
      >
        {/* Selection halo */}
        {isSel && (
          <circle
            cx={topP.sx}
            cy={topP.sy}
            r={washerRx + 3.5}
            fill="none"
            stroke={palette.accent}
            strokeWidth={1.6}
            strokeDasharray="2.5 2"
          />
        )}
        {/* Steel washer */}
        <ellipse
          cx={baseP.sx}
          cy={baseP.sy}
          rx={washerRx}
          ry={washerRy}
          fill={isDark ? '#cbd5e1' : '#475569'}
          stroke={palette.bg}
          strokeWidth={0.7}
        />
        {/* Anchor threaded stem */}
        <line
          x1={baseP.sx}
          y1={baseP.sy}
          x2={topP.sx}
          y2={topP.sy}
          stroke={col}
          strokeWidth={rodW}
          strokeLinecap="round"
        />
        {/* Hex nut cap */}
        <ellipse
          cx={topP.sx}
          cy={topP.sy}
          rx={Math.max(2.6, rodW * 0.92)}
          ry={Math.max(1.4, rodW * 0.55)}
          fill={col}
          stroke={isSel ? palette.ink : palette.bg}
          strokeWidth={isSel ? 1.1 : 0.7}
        />
        {/* Upward red tension arrow */}
        {hasTension && arrowTip && (
          <g pointerEvents="none">
            <line
              x1={topP.sx}
              y1={topP.sy - 2}
              x2={arrowTip.sx}
              y2={arrowTip.sy}
              stroke={palette.ng}
              strokeWidth={1.5}
            />
            <polygon
              points={`${arrowTip.sx},${arrowTip.sy - 2.5} ${arrowTip.sx - 2.8},${arrowTip.sy + 3.2} ${arrowTip.sx + 2.8},${arrowTip.sy + 3.2}`}
              fill={palette.ng}
            />
            {idx === peakTensionIdx && (
              <text
                x={arrowTip.sx + (arrowTip.sx >= paneCx ? 5 : -5)}
                y={arrowTip.sy + 2}
                fill={palette.ng}
                fontSize={7.8}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
                textAnchor={arrowTip.sx >= paneCx ? 'start' : 'end'}
              >
                ↑Tmax={formatForce(tensKN, unit, 1)}
              </text>
            )}
          </g>
        )}
      </g>
    );
  };

  // Helper: 3D curved moment arrow arc in X-Z (Muy) or Y-Z (Mux) plane above column top
  const render3DMomentArc = (
    axis: 'X' | 'Y',
    valueKNm: number,
    color: string
  ) => {
    if (Math.abs(valueKNm) < 1e-3) return null;
    const rad = Math.max(baseRef * 0.14, 75);
    const zCenter = colTopZ + baseRef * 0.04;
    const steps = 10;
    const sgn = valueKNm >= 0 ? 1 : -1;
    // Right-Hand Rule:
    // +Muy curls from -X over +Z to +X (theta from -70° to +70° in X-Z plane)
    // +Mux curls from +Y over +Z to -Y (theta from -70° to +70° where sin(theta) -> -Y)
    const pts2D: Array<{ sx: number; sy: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const th = (-0.38 + 0.76 * frac) * Math.PI * sgn;
      const p3: Vec3 =
        axis === 'Y'
          ? { x: rad * Math.sin(th), y: 0, z: zCenter + rad * Math.cos(th) }
          : { x: 0, y: -rad * Math.sin(th), z: zCenter + rad * Math.cos(th) };
      const prj = project(p3);
      pts2D.push({ sx: prj.sx, sy: prj.sy });
    }
    const dPath = pts2D
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.sx.toFixed(1)} ${pt.sy.toFixed(1)}`)
      .join(' ');
    const last = pts2D[pts2D.length - 1];
    const prev = pts2D[pts2D.length - 2];
    const ang = Math.atan2(last.sy - prev.sy, last.sx - prev.sx);
    const ah = 5.2;
    const aw = 2.6;
    const pA = {
      x: last.sx - ah * Math.cos(ang) + aw * Math.sin(ang),
      y: last.sy - ah * Math.sin(ang) - aw * Math.cos(ang),
    };
    const pB = {
      x: last.sx - ah * Math.cos(ang) - aw * Math.sin(ang),
      y: last.sy - ah * Math.sin(ang) + aw * Math.cos(ang),
    };
    return (
      <g key={`m-arc-${axis}`} pointerEvents="none">
        <path d={dPath} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
        <polygon
          points={`${last.sx.toFixed(1)},${last.sy.toFixed(1)} ${pA.x.toFixed(1)},${pA.y.toFixed(1)} ${pB.x.toFixed(1)},${pB.y.toFixed(1)}`}
          fill={color}
        />
      </g>
    );
  };

  // Pick a clean front-side anchor for the hef callout & clean pedestal bottom edges for N2 / B2 labels
  const frontMostAnchor = embeddedAnchorsSorted[embeddedAnchorsSorted.length - 1];
  const pedCornerBottoms = [
    { x: -pedN / 2, y: -pedB / 2, z: -pedVisH },
    { x: pedN / 2, y: -pedB / 2, z: -pedVisH },
    { x: pedN / 2, y: pedB / 2, z: -pedVisH },
    { x: -pedN / 2, y: pedB / 2, z: -pedVisH },
  ];
  // Choose front-most X-edge and front-most Y-edge on pedestal bottom
  const yFrontSign = camDir.y <= 0 ? -1 : 1;
  const xFrontSign = camDir.x >= 0 ? 1 : -1;
  const xEdgeMid = project({ x: 0, y: (yFrontSign * pedB) / 2, z: -pedVisH });
  const yEdgeMid = project({ x: (xFrontSign * pedN) / 2, y: 0, z: -pedVisH });
  const haEdgeMid = project({
    x: (xFrontSign * pedN) / 2,
    y: (yFrontSign * pedB) / 2,
    z: -pedVisH * 0.5,
  });

  // Grout callout anchor on the right-most front corner of the grout layer
  const groutCalloutPt =
    groutMm > 0
      ? project({
          x: (xFrontSign * plateN) / 2,
          y: (yFrontSign * plateB) / 2,
          z: groutVisH * 0.5,
        })
      : null;

  // Axial Pu arrow above column top
  const puStart = project({ x: 0, y: 0, z: colTopZ + baseRef * 0.27 });
  const puEnd = project({ x: 0, y: 0, z: colTopZ + baseRef * 0.04 });

  // Shear Vux / Vuy resultant vector at column base
  const shearMag = Math.hypot(result.vuXKN, result.vuYKN);
  const shearColor = isDark ? '#38bdf8' : '#0284c7';
  const shearVec =
    shearMag > 1e-3
      ? (() => {
          const ux = result.vuXKN / shearMag;
          const uy = result.vuYKN / shearMag;
          const len = baseRef * 0.24;
          const zV = plateTopZ + colStubH * 0.55;
          return {
            p1: project({ x: -ux * len * 0.35, y: -uy * len * 0.35, z: zV }),
            p2: project({ x: ux * len * 0.85, y: uy * len * 0.85, z: zV }),
          };
        })()
      : null;

  return (
    <g>
      <defs>
        <clipPath id="bp-3d-pane-clip">
          <rect x={paneLeft} y={paneTop} width={paneWidth} height={paneHeight} />
        </clipPath>
      </defs>

      {/* Right-pane header */}
      {!reportMode && (
        <text x={paneCx} y={42} fill={palette.muted} fontSize={9.4} textAnchor="middle">
          3D 斜視剖面 · 基座 {pedN}×{pedB}×{pedHeightMm} mm{groutMm > 0 ? ` · 水泥層 ${groutMm}mm` : ''}
        </text>
      )}

      {/* Interactive orbit capture layer covering the entire right pane */}
      <g
        clipPath="url(#bp-3d-pane-clip)"
        style={{
          cursor: interactive ? (isOrbiting ? 'grabbing' : 'grab') : 'default',
          touchAction: 'none',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Transparent hit area for smooth dragging anywhere in right pane */}
        <rect
          x={paneLeft}
          y={paneTop}
          width={paneWidth}
          height={paneHeight}
          fill="transparent"
        />

        {/* Load summary readout top-right of 3D pane */}
        <g fontFamily="JetBrains Mono, monospace" pointerEvents="none" textAnchor="end">
          <text
            x={paneLeft + paneWidth - 10}
            y={paneTop + (reportMode ? 14 : 22)}
            fill={palette.ink}
            fontSize={8.2}
            fontWeight={600}
          >
            Pu={formatForce(input.puKN, unit, 0)} · Vu={formatForce(result.vuResultantKN, unit, 0)}
          </text>
          <text
            x={paneLeft + paneWidth - 10}
            y={paneTop + (reportMode ? 26 : 34)}
            fill={palette.warn}
            fontSize={8.0}
            fontWeight={600}
          >
            Mux={formatMoment(result.muXKNm, unit, 0)} · Muy={formatMoment(result.muYKNm, unit, 0)}
          </text>
          {result.compressionAreaRatio > 0.005 && (
            <text
              x={paneLeft + paneWidth - 10}
              y={paneTop + (reportMode ? 38 : 46)}
              fill={result.bearingRatio <= 1.0 ? palette.ok : palette.ng}
              fontSize={7.8}
              fontWeight={700}
            >
              fp={formatStress(result.bearingStressMpa, 1)} · 壓區 {(result.compressionAreaRatio * 100).toFixed(0)}%
            </text>
          )}
        </g>

        {/* Live Rotating 3D Right-Hand Coordinate Triad */}
        <g fontFamily="JetBrains Mono, monospace" fontSize={7.2} pointerEvents="none">
          <circle cx={triadOrigin.sx} cy={triadOrigin.sy} r={2.2} fill={palette.muted} />
          {triadAxes.map((ax) => {
            const dx = ax.end.sx - triadOrigin.sx;
            const dy = ax.end.sy - triadOrigin.sy;
            const len = Math.hypot(dx, dy);
            const ux = len > 1e-3 ? dx / len : 0;
            const uy = len > 1e-3 ? dy / len : 0;
            const lx = ax.end.sx + ux * 6.5;
            const ly = ax.end.sy + uy * 6.5 + 2.4;
            return (
              <g key={ax.label}>
                <line
                  x1={triadOrigin.sx}
                  y1={triadOrigin.sy}
                  x2={ax.end.sx}
                  y2={ax.end.sy}
                  stroke={ax.color}
                  strokeWidth={1.3}
                />
                {len > 4 && (
                  <circle cx={ax.end.sx} cy={ax.end.sy} r={1.8} fill={ax.color} />
                )}
                <text x={lx} y={ly} fill={ax.color} fontWeight={700} textAnchor="middle">
                  {ax.label}
                </text>
              </g>
            );
          })}
        </g>

        {/* LAYER 1: Pedestal Back Faces (translucent wireframe depth cue) */}
        <g pointerEvents="none">
          {pedBackFaces.map((f) => (
            <polygon
              key={f.key}
              points={toPointsAttr(f.pts)}
              fill={f.fill}
              fillOpacity={f.fillOpacity}
              stroke={f.stroke}
              strokeWidth={0.75}
              strokeDasharray="3 3"
              strokeOpacity={0.55}
            />
          ))}
        </g>

        {/* LAYER 2: Embedded Shear Lug + Embedded Anchor Rods inside Concrete Pedestal */}
        <g pointerEvents="none">
          {lugFaces.map((f) => (
            <polygon
              key={f.key}
              points={toPointsAttr(f.pts)}
              fill={f.fill}
              fillOpacity={f.fillOpacity}
              stroke={f.stroke}
              strokeWidth={f.strokeWidth}
            />
          ))}

          {embeddedAnchorsSorted.map(({ a, idx }) => {
            const util = anchorUtils[idx] ?? 0;
            const col = getAnchorColor(util);
            const isSel = selectedIdSet.has(a.id);
            const pTop = project({ x: a.xMm, y: a.yMm, z: plateBotZ });
            const pBot = project({ x: a.xMm, y: a.yMm, z: -hefVis });
            const rodW = Math.max(2.1, Math.min(4.0, input.anchorDiaMm * rawScale * 0.72));

            // Hook tip pointing inward toward pedestal center
            const rDist = Math.hypot(a.xMm, a.yMm);
            const inX = rDist > 1e-3 ? -a.xMm / rDist : 1;
            const inY = rDist > 1e-3 ? -a.yMm / rDist : 0;
            const pHookTip = isHook
              ? project({
                  x: a.xMm + inX * hookLenMm,
                  y: a.yMm + inY * hookLenMm,
                  z: -hefVis,
                })
              : null;

            const headHalf = Math.max(input.anchorDiaMm * 1.15, baseRef * 0.024);
            const headPts: Vec3[] = [
              { x: a.xMm - headHalf, y: a.yMm - headHalf, z: -hefVis },
              { x: a.xMm + headHalf, y: a.yMm - headHalf, z: -hefVis },
              { x: a.xMm + headHalf, y: a.yMm + headHalf, z: -hefVis },
              { x: a.xMm - headHalf, y: a.yMm + headHalf, z: -hefVis },
            ];

            return (
              <g key={`anc-emb-${a.id}`} opacity={isSel ? 1 : 0.92}>
                <line
                  x1={pTop.sx}
                  y1={pTop.sy}
                  x2={pBot.sx}
                  y2={pBot.sy}
                  stroke={col}
                  strokeWidth={isSel ? rodW + 1.1 : rodW}
                  strokeLinecap="round"
                />
                {isHook && pHookTip ? (
                  <line
                    x1={pBot.sx}
                    y1={pBot.sy}
                    x2={pHookTip.sx}
                    y2={pHookTip.sy}
                    stroke={col}
                    strokeWidth={isSel ? rodW + 1.0 : rodW}
                    strokeLinecap="round"
                  />
                ) : (
                  <polygon
                    points={toPointsAttr(headPts)}
                    fill={col}
                    stroke={palette.bg}
                    strokeWidth={0.6}
                  />
                )}
              </g>
            );
          })}
        </g>

        {/* LAYER 3: Translucent Concrete Pedestal Front Faces (X-Ray CAD look) */}
        <g pointerEvents="none">
          {pedFrontFaces.map((f) => (
            <polygon
              key={f.key}
              points={toPointsAttr(f.pts)}
              fill={f.fill}
              fillOpacity={f.fillOpacity}
              stroke={f.stroke}
              strokeWidth={f.strokeWidth}
              strokeLinejoin="round"
            />
          ))}
          {/* Subtle bottom edge shadow contour */}
          <polygon
            points={toPointsAttr(pedCornerBottoms)}
            fill="none"
            stroke={palette.pedStroke}
            strokeWidth={0.8}
            strokeOpacity={0.5}
          />
        </g>

        {/* LAYER 4: Beveled Non-Shrink Cement Grout Layer (無收縮水泥層 tg) */}
        {groutFaces.length > 0 && (
          <g pointerEvents="none">
            {groutFaces.map((f) => (
              <polygon
                key={f.key}
                points={toPointsAttr(f.pts)}
                fill={f.fill}
                fillOpacity={f.fillOpacity}
                stroke={f.stroke}
                strokeWidth={f.strokeWidth}
                strokeLinejoin="round"
              />
            ))}
          </g>
        )}

        {/* LAYER 5: Steel Base Plate + Top Biaxial Stress Map + Tilted Neutral Axis N.A. */}
        <g pointerEvents="none">
          {plateFaces.map((f) => (
            <polygon
              key={f.key}
              points={toPointsAttr(f.pts)}
              fill={f.fill}
              fillOpacity={f.fillOpacity}
              stroke={f.stroke}
              strokeWidth={f.strokeWidth}
              strokeLinejoin="round"
            />
          ))}

          {/* Biaxial bearing / uplift stress field across top face of base plate */}
          {stressCells.map((cell) => (
            <polygon
              key={cell.key}
              points={toPointsAttr(cell.pts)}
              fill={cell.fill}
              fillOpacity={isDark ? 0.42 : 0.48}
              stroke="none"
            />
          ))}

          {/* Re-stroke plate top outer border crisply over stress cells */}
          {camDir.z > 0.02 && (
            <polygon
              points={toPointsAttr([
                { x: -plateN / 2, y: -plateB / 2, z: plateTopZ + 0.25 },
                { x: plateN / 2, y: -plateB / 2, z: plateTopZ + 0.25 },
                { x: plateN / 2, y: plateB / 2, z: plateTopZ + 0.25 },
                { x: -plateN / 2, y: plateB / 2, z: plateTopZ + 0.25 },
              ])}
              fill="none"
              stroke={palette.plateStroke}
              strokeWidth={1.3}
              strokeLinejoin="round"
            />
          )}

          {/* Tilted Neutral Axis N.A. across 3D base plate */}
          {naSeg && (() => {
            const p1 = project({ x: naSeg.p1.x, y: naSeg.p1.y, z: plateTopZ + 0.4 });
            const p2 = project({ x: naSeg.p2.x, y: naSeg.p2.y, z: plateTopZ + 0.4 });
            return (
              <g>
                <line
                  x1={p1.sx}
                  y1={p1.sy}
                  x2={p2.sx}
                  y2={p2.sy}
                  stroke={palette.ink}
                  strokeWidth={1.6}
                  strokeDasharray="4 2.5"
                />
                <text
                  x={(p1.sx + p2.sx) / 2}
                  y={(p1.sy + p2.sy) / 2 - 3}
                  fill={palette.ink}
                  fontSize={7.2}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={700}
                  textAnchor="middle"
                >
                  N.A.
                </text>
              </g>
            );
          })()}
        </g>

        {/* LAYER 6A: Protruding Anchor Tops behind column */}
        {backAnchorTops.map(renderAnchorTop)}

        {/* LAYER 6B: Extruded 3D Steel Column Shaft */}
        <g pointerEvents="none">
          {colFaces.map((f) => (
            <polygon
              key={f.key}
              points={toPointsAttr(f.pts)}
              fill={f.fill}
              fillOpacity={f.fillOpacity}
              stroke={f.stroke}
              strokeWidth={f.strokeWidth}
              strokeLinejoin="round"
            />
          ))}
          {hollowTopPts && (
            <polygon
              points={toPointsAttr(hollowTopPts)}
              fill={palette.bg}
              fillOpacity={0.85}
              stroke={palette.colStroke}
              strokeWidth={0.95}
              strokeLinejoin="round"
            />
          )}
        </g>

        {/* LAYER 6C: Protruding Anchor Tops in front of column */}
        {frontAnchorTops.map(renderAnchorTop)}

        {/* LAYER 7: 3D External Load Vectors (Pu, Vu, Mux, Muy) */}
        <g pointerEvents="none">
          {/* Axial force Pu */}
          {Math.abs(input.puKN) > 1e-3 && (() => {
            const isComp = input.puKN >= 0;
            const colP = isComp ? palette.ink : palette.ng;
            const tip = isComp ? puEnd : puStart;
            const tail = isComp ? puStart : puEnd;
            const ang = Math.atan2(tip.sy - tail.sy, tip.sx - tail.sx);
            const ah = 6;
            const aw = 3.2;
            const pA = {
              x: tip.sx - ah * Math.cos(ang) + aw * Math.sin(ang),
              y: tip.sy - ah * Math.sin(ang) - aw * Math.cos(ang),
            };
            const pB = {
              x: tip.sx - ah * Math.cos(ang) - aw * Math.sin(ang),
              y: tip.sy - ah * Math.sin(ang) + aw * Math.cos(ang),
            };
            return (
              <g>
                <line
                  x1={tail.sx}
                  y1={tail.sy}
                  x2={tip.sx}
                  y2={tip.sy}
                  stroke={colP}
                  strokeWidth={1.8}
                />
                <polygon
                  points={`${tip.sx.toFixed(1)},${tip.sy.toFixed(1)} ${pA.x.toFixed(1)},${pA.y.toFixed(1)} ${pB.x.toFixed(1)},${pB.y.toFixed(1)}`}
                  fill={colP}
                />
                <text
                  x={puStart.sx + 5}
                  y={puStart.sy + 3}
                  fill={colP}
                  fontSize={7.8}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={700}
                >
                  Pu
                </text>
              </g>
            );
          })()}

          {/* Horizontal Shear Vu resultant */}
          {shearVec && (() => {
            const { p1, p2 } = shearVec;
            const ang = Math.atan2(p2.sy - p1.sy, p2.sx - p1.sx);
            const ah = 5.5;
            const aw = 2.8;
            const pA = {
              x: p2.sx - ah * Math.cos(ang) + aw * Math.sin(ang),
              y: p2.sy - ah * Math.sin(ang) - aw * Math.cos(ang),
            };
            const pB = {
              x: p2.sx - ah * Math.cos(ang) - aw * Math.sin(ang),
              y: p2.sy - ah * Math.sin(ang) + aw * Math.cos(ang),
            };
            return (
              <g>
                <line x1={p1.sx} y1={p1.sy} x2={p2.sx} y2={p2.sy} stroke={shearColor} strokeWidth={1.6} />
                <polygon
                  points={`${p2.sx.toFixed(1)},${p2.sy.toFixed(1)} ${pA.x.toFixed(1)},${pA.y.toFixed(1)} ${pB.x.toFixed(1)},${pB.y.toFixed(1)}`}
                  fill={shearColor}
                />
                <text
                  x={p2.sx + (p2.sx >= p1.sx ? 4 : -4)}
                  y={p2.sy + 2.5}
                  fill={shearColor}
                  fontSize={7.4}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={700}
                  textAnchor={p2.sx >= p1.sx ? 'start' : 'end'}
                >
                  Vu
                </text>
              </g>
            );
          })()}

          {/* Curved 3D Moment Arcs */}
          {render3DMomentArc('Y', result.muYKNm, palette.warn)}
          {render3DMomentArc('X', result.muXKNm, isDark ? '#fb923c' : '#ea580c')}
        </g>

        {/* LAYER 8: Crisp CAD Callouts (N2, B2, ha, hef, grout layer, shear lug) */}
        <g fontFamily="JetBrains Mono, monospace" fontSize={7.3} pointerEvents="none">
          <text
            x={xEdgeMid.sx}
            y={xEdgeMid.sy + 11}
            fill={palette.muted}
            fontWeight={600}
            textAnchor="middle"
          >
            N₂={pedN}
          </text>
          <text
            x={yEdgeMid.sx + (yEdgeMid.sx >= paneCx ? 8 : -8)}
            y={yEdgeMid.sy + 9}
            fill={palette.muted}
            fontWeight={600}
            textAnchor={yEdgeMid.sx >= paneCx ? 'start' : 'end'}
          >
            B₂={pedB}
          </text>
          <text
            x={haEdgeMid.sx + (haEdgeMid.sx >= paneCx ? 7 : -7)}
            y={haEdgeMid.sy + 3}
            fill={palette.muted}
            fontWeight={600}
            textAnchor={haEdgeMid.sx >= paneCx ? 'start' : 'end'}
          >
            ha={pedHeightMm}
          </text>

          {/* Embedment depth hef label near front-most anchor */}
          {frontMostAnchor && (() => {
            const pBot = project({
              x: frontMostAnchor.a.xMm,
              y: frontMostAnchor.a.yMm,
              z: -hefVis,
            });
            return (
              <text
                x={pBot.sx + (pBot.sx >= paneCx ? 6 : -6)}
                y={pBot.sy + 4}
                fill={palette.accent}
                fontSize={7.2}
                fontWeight={700}
                textAnchor={pBot.sx >= paneCx ? 'start' : 'end'}
              >
                hef={input.anchorEmbedmentMm}
              </text>
            );
          })()}

          {/* Non-shrink cement grout callout */}
          {groutCalloutPt && (
            <g>
              <line
                x1={groutCalloutPt.sx}
                y1={groutCalloutPt.sy}
                x2={groutCalloutPt.sx + (groutCalloutPt.sx >= paneCx ? 18 : -18)}
                y2={groutCalloutPt.sy + 4}
                stroke={palette.groutStroke}
                strokeWidth={0.9}
              />
              <text
                x={groutCalloutPt.sx + (groutCalloutPt.sx >= paneCx ? 20 : -20)}
                y={groutCalloutPt.sy + 6.5}
                fill={palette.groutStroke}
                fontSize={7.2}
                fontWeight={700}
                textAnchor={groutCalloutPt.sx >= paneCx ? 'start' : 'end'}
              >
                無收縮水泥層 {groutMm}mm
              </text>
            </g>
          )}

          {/* Shear lug callout */}
          {hasShearLug && (() => {
            const lugPt = project({ x: 0, y: 0, z: -lugVisD });
            return (
              <text
                x={lugPt.sx}
                y={lugPt.sy + 10}
                fill={palette.ink}
                fontSize={7.2}
                fontWeight={700}
                textAnchor="middle"
              >
                剪力鍵 hsl={input.shearLugDepthMm ?? 100}mm
              </text>
            );
          })()}
        </g>

        {/* Bottom-left live orbit angle badge */}
        <g pointerEvents="none" fontFamily="JetBrains Mono, monospace">
          <rect
            x={paneLeft + 8}
            y={reportMode ? paneTop + paneHeight - 18 : svgHeight - 36}
            width={interactive ? 158 : 114}
            height={15}
            rx={3}
            fill={isDark ? '#151c27' : '#e2e8f0'}
            fillOpacity={0.85}
          />
          <text
            x={paneLeft + 14}
            y={reportMode ? paneTop + paneHeight - 7.5 : svgHeight - 25.5}
            fill={palette.muted}
            fontSize={7.0}
            fontWeight={600}
          >
            {interactive
              ? `方位 ${camera.yawDeg}° · 仰角 ${camera.pitchDeg}° · 拖曳旋轉`
              : `方位 ${camera.yawDeg}° · 仰角 ${camera.pitchDeg}°`}
          </text>
        </g>
      </g>

      {/* Bottom engineering summary line matching 2D view */}
      {!reportMode && (
        <text
          x={paneCx}
          y={svgHeight - 10}
          fill={palette.muted}
          fontSize={8.0}
          fontFamily="JetBrains Mono, monospace"
          textAnchor="middle"
          pointerEvents="none"
        >
          fc&apos;={formatStress(input.concreteFcMpa, 0)} · tp={input.plateThicknessMm}mm
          {groutMm > 0 ? ` · 無收縮水泥層 tg=${groutMm}mm` : ''} · ex={result.eccentricityMm.toFixed(0)} ey=
          {result.eccentricityYMm.toFixed(0)} mm
        </text>
      )}
    </g>
  );
};
