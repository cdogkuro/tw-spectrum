import type { BasePlateFemContourGrid, BasePlateFemPeakPoint } from '../types/steel';
import { KN_PER_TF } from '../engine/steelDesignEngine';

/**
 * Exact 12-band discrete rainbow palette matching midas Design+ contour plots:
 * Band 0 (most negative / red) -> Band 6 (green / near-zero) -> Band 11 (most positive / deep blue)
 */
export const MIDAS_CONTOUR_COLORS: readonly string[] = [
  '#ff0000', // 0: Red
  '#ff5500', // 1: Orange-Red
  '#ffaa00', // 2: Orange
  '#ffee00', // 3: Yellow
  '#b0f500', // 4: Chartreuse
  '#52ee00', // 5: Lime
  '#00e800', // 6: Green
  '#00eb78', // 7: Spring Green
  '#00e8bd', // 8: Aquamarine
  '#00e1ff', // 9: Cyan
  '#0090ff', // 10: Sky Blue
  '#0032ff', // 11: Deep Blue
];

export type FemContourFieldId = 'mxx' | 'myy' | 'vxx' | 'vyy' | 'mxy' | 'q' | 'w';
export type FemContourDataMode = 'raw' | 'nodal';
export type FemContourUnitMode = 'tonf' | 'kN';

export interface MidasLegendScale {
  /** 13 tick boundary values: ticks[0]=trueMin, ticks[1..11]=inner 10 linear bands, ticks[12]=trueMax */
  ticks: number[];
  /** True minimum value in active elements */
  trueMin: number;
  /** True maximum value in active elements */
  trueMax: number;
  /** Whether robust outlier clamping was applied on band 0 / band 11 */
  isClamped: boolean;
}

export interface ContourFieldDescriptor {
  id: FemContourFieldId;
  shortName: string;
  sectionGroup: 'moment' | 'shear' | 'contact';
  midasHeader: string;
  rawSubtitle: string;
  nodalSubtitle: string;
  unitLabel: (u: FemContourUnitMode) => string;
  scaleFactor: (u: FemContourUnitMode) => number;
  skipClamped: boolean;
  isShearOrSignedSpike: boolean;
}

export const CONTOUR_FIELD_META: Record<FemContourFieldId, ContourFieldDescriptor> = {
  mxx: {
    id: 'mxx',
    shortName: 'Mxx',
    sectionGroup: 'moment',
    midasHeader: '彎矩圖 · (1) Mxx',
    rawSubtitle: '未提供依結點平均之單元內力值',
    nodalSubtitle: '標準 FEM 節點平均設計彎矩',
    unitLabel: (u) => (u === 'kN' ? 'kN·m/m' : 'tonf·m/m'),
    scaleFactor: (u) => (u === 'kN' ? 1 : 1 / KN_PER_TF),
    skipClamped: true,
    isShearOrSignedSpike: true,
  },
  myy: {
    id: 'myy',
    shortName: 'Myy',
    sectionGroup: 'moment',
    midasHeader: '彎矩圖 · (2) Myy',
    rawSubtitle: '未提供依結點平均之單元內力值',
    nodalSubtitle: '標準 FEM 節點平均設計彎矩',
    unitLabel: (u) => (u === 'kN' ? 'kN·m/m' : 'tonf·m/m'),
    scaleFactor: (u) => (u === 'kN' ? 1 : 1 / KN_PER_TF),
    skipClamped: true,
    isShearOrSignedSpike: true,
  },
  vxx: {
    id: 'vxx',
    shortName: 'Vxx',
    sectionGroup: 'shear',
    midasHeader: '剪力圖 · (1) Vxx',
    rawSubtitle: '未提供依結點平均之單元內力值',
    nodalSubtitle: '標準 FEM 節點平均板剪力',
    unitLabel: (u) => (u === 'kN' ? 'kN/m' : 'tonf/m'),
    scaleFactor: (u) => (u === 'kN' ? 1 : 1 / KN_PER_TF),
    skipClamped: true,
    isShearOrSignedSpike: true,
  },
  vyy: {
    id: 'vyy',
    shortName: 'Vyy',
    sectionGroup: 'shear',
    midasHeader: '剪力圖 · (2) Vyy',
    rawSubtitle: '未提供依結點平均之單元內力值',
    nodalSubtitle: '標準 FEM 節點平均板剪力',
    unitLabel: (u) => (u === 'kN' ? 'kN/m' : 'tonf/m'),
    scaleFactor: (u) => (u === 'kN' ? 1 : 1 / KN_PER_TF),
    skipClamped: true,
    isShearOrSignedSpike: true,
  },
  mxy: {
    id: 'mxy',
    shortName: 'Mxy',
    sectionGroup: 'moment',
    midasHeader: '扭轉彎矩圖 · Mxy',
    rawSubtitle: '未提供依結點平均之單元內力值',
    nodalSubtitle: '標準 FEM 節點平均扭轉彎矩',
    unitLabel: (u) => (u === 'kN' ? 'kN·m/m' : 'tonf·m/m'),
    scaleFactor: (u) => (u === 'kN' ? 1 : 1 / KN_PER_TF),
    skipClamped: true,
    isShearOrSignedSpike: true,
  },
  q: {
    id: 'q',
    shortName: '承壓 q',
    sectionGroup: 'contact',
    midasHeader: '混凝土承壓應力分佈 · q',
    rawSubtitle: '基底線性接觸承壓應力',
    nodalSubtitle: '基底線性接觸承壓應力',
    unitLabel: (u) => (u === 'kN' ? 'MPa' : 'kgf/cm²'),
    scaleFactor: (u) => (u === 'kN' ? 1 : 10.197162),
    skipClamped: false,
    isShearOrSignedSpike: false,
  },
  w: {
    id: 'w',
    shortName: '撓度 w',
    sectionGroup: 'contact',
    midasHeader: '底板垂直撓度分佈 · w',
    rawSubtitle: '2D Plate FEM 節點垂直變位',
    nodalSubtitle: '2D Plate FEM 節點垂直變位',
    unitLabel: () => 'mm',
    scaleFactor: () => 1,
    skipClamped: false,
    isShearOrSignedSpike: false,
  },
};

export function getContourFieldArrayAndPeak(
  contour: BasePlateFemContourGrid,
  fieldId: FemContourFieldId,
  dataMode: FemContourDataMode
): { data: Float32Array; peak: BasePlateFemPeakPoint } {
  const isRaw = dataMode === 'raw';
  switch (fieldId) {
    case 'mxx':
      return isRaw
        ? { data: contour.mxxRaw, peak: contour.peaks.mxxRaw }
        : { data: contour.mxxNodalAvg, peak: contour.peaks.mxxNodalAvg };
    case 'myy':
      return isRaw
        ? { data: contour.myyRaw, peak: contour.peaks.myyRaw }
        : { data: contour.myyNodalAvg, peak: contour.peaks.myyNodalAvg };
    case 'vxx':
      return isRaw
        ? { data: contour.vxxRaw, peak: contour.peaks.vxxRaw }
        : { data: contour.vxxNodalAvg, peak: contour.peaks.vxxNodalAvg };
    case 'vyy':
      return isRaw
        ? { data: contour.vyyRaw, peak: contour.peaks.vyyRaw }
        : { data: contour.vyyNodalAvg, peak: contour.peaks.vyyNodalAvg };
    case 'mxy':
      return isRaw
        ? { data: contour.mxyRaw, peak: contour.peaks.mxyRaw }
        : { data: contour.mxyNodalAvg, peak: contour.peaks.mxyNodalAvg };
    case 'q':
      return { data: contour.qMpa, peak: contour.peaks.qMpa };
    case 'w':
      return { data: contour.wMm, peak: contour.peaks.wMm };
  }
}

function sortedQuantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(sorted.length - 1, lo + 1);
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/**
 * Compute 12-band midas-style legend scale (13 boundary ticks).
 * For moment/shear fields with sharp corner stress concentrations, bands 1..10 span
 * the robust interior percentile range [pLow, pHigh] linearly while band 0 catches
 * [trueMin, pLow] and band 11 catches [pHigh, trueMax] — matching midas Design+.
 */
export function computeMidasLegendScale(
  data: Float32Array,
  clampedElem: Uint8Array,
  skipClamped: boolean,
  scaleFactor: number,
  robustOutlierClamp: boolean
): MidasLegendScale {
  const vals: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (skipClamped && clampedElem[i]) continue;
    const v = data[i] * scaleFactor;
    if (Number.isFinite(v)) vals.push(v);
  }
  if (vals.length === 0) {
    const ticks = Array.from({ length: 13 }, (_, i) => i - 6);
    return { ticks, trueMin: 0, trueMax: 0, isClamped: false };
  }
  vals.sort((a, b) => a - b);
  const trueMin = vals[0];
  const trueMax = vals[vals.length - 1];
  const fullSpan = trueMax - trueMin;

  if (fullSpan < 1e-9) {
    const pad = Math.max(Math.abs(trueMin) * 0.1, 1);
    const ticks = Array.from({ length: 13 }, (_, i) => trueMin - pad + (2 * pad * i) / 12);
    return { ticks, trueMin, trueMax, isClamped: false };
  }

  if (robustOutlierClamp && vals.length >= 24) {
    const qLow = sortedQuantile(vals, 0.035);
    const qHigh = sortedQuantile(vals, 0.965);
    const innerSpan = qHigh - qLow;
    const hasLowOutlier = qLow - trueMin > 0.12 * innerSpan;
    const hasHighOutlier = trueMax - qHigh > 0.12 * innerSpan;
    if (innerSpan > fullSpan * 0.02 && (hasLowOutlier || hasHighOutlier)) {
      const b1 = hasLowOutlier ? qLow : trueMin + fullSpan / 12;
      const b11 = hasHighOutlier ? qHigh : trueMax - fullSpan / 12;
      if (b11 - b1 > 1e-9) {
        const ticks: number[] = new Array(13);
        ticks[0] = trueMin;
        for (let i = 1; i <= 11; i++) {
          ticks[i] = b1 + ((i - 1) / 10) * (b11 - b1);
        }
        ticks[12] = trueMax;
        return { ticks, trueMin, trueMax, isClamped: true };
      }
    }
  }

  const ticks = Array.from({ length: 13 }, (_, i) => trueMin + (fullSpan * i) / 12);
  return { ticks, trueMin, trueMax, isClamped: false };
}

/** Map a scaled value to band index 0..11 using the 13-tick midas legend scale */
export function mapValueToMidasBand(val: number, scale: MidasLegendScale): number {
  const { ticks } = scale;
  if (val <= ticks[1]) return 0;
  if (val >= ticks[11]) return 11;
  const span = ticks[11] - ticks[1];
  if (span <= 1e-12) return 6;
  const idx = 1 + Math.floor(((val - ticks[1]) / span) * 10);
  return Math.max(1, Math.min(10, idx));
}

export function getMidasBandColor(val: number, scale: MidasLegendScale): string {
  return MIDAS_CONTOUR_COLORS[mapValueToMidasBand(val, scale)];
}

/** Crisp midas-style numeric tick formatter (no trailing clutter, never overflows staggered slots) */
export function formatMidasTick(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const av = Math.abs(v);
  if (av < 1e-4) return '0.00';
  if (av >= 100) return v.toFixed(0);
  if (av >= 10) return v.toFixed(2);
  return v.toFixed(2);
}

/** Format value for peak callout badge */
export function formatMidasCalloutValue(v: number, unit: string): string {
  const av = Math.abs(v);
  const numStr = av >= 100 ? v.toFixed(1) : av >= 1 ? v.toFixed(2) : v.toFixed(3);
  return `${numStr} ${unit}`;
}
