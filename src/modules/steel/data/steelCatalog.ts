import type {
  AnchorRodGradeSpec,
  BoltGradeSpec,
  ComputedSectionProps,
  SteelMaterialGrade,
  SteelSectionCatalogItem,
  SteelSectionCategory,
  WeldElectrodeSpec,
} from '../types/steel';

/** 台灣常用結構鋼材規範 (CNS 13812 / CNS 2947 / CNS 2473 / ASTM)
 *  註：台灣鋼構規範 §1.4 採 E = 2,040 tonf/cm² (200,056 MPa)、G = 785 tonf/cm² (76,982 MPa) */
const TW_STEEL_E_MPA = 2040 * 98.0665; // 200,055.66 MPa → 精準對應 2,040 tonf/cm²
const TW_STEEL_G_MPA = 785 * 98.0665; // 76,982.20 MPa → 精準對應 785 tonf/cm²

export const STEEL_MATERIALS: SteelMaterialGrade[] = [
  {
    id: 'SN490B',
    name: 'SN490B（建築結構用耐震鋼）',
    standard: 'CNS 13812 / t≤40mm: 3314 · 40<t≤100mm: 3008 kgf/cm²',
    fyMpa: 325,
    fuMpa: 490,
    eMpa: TW_STEEL_E_MPA,
    gMpa: TW_STEEL_G_MPA,
    ry: 1.1,
    rt: 1.1,
  },
  {
    id: 'SN400B',
    name: 'SN400B（建築結構用鋼）',
    standard: 'CNS 13812 / t≤40mm: 2396 · 40<t≤100mm: 2192 kgf/cm²',
    fyMpa: 235,
    fuMpa: 400,
    eMpa: TW_STEEL_E_MPA,
    gMpa: TW_STEEL_G_MPA,
    ry: 1.3,
    rt: 1.2,
  },
  {
    id: 'SM570M',
    name: 'SM570M（高強度焊接結構鋼）',
    standard: 'CNS 2947 / t≤40mm: 4589 · 40<t≤75mm: 4385 kgf/cm²',
    fyMpa: 450,
    fuMpa: 570,
    eMpa: TW_STEEL_E_MPA,
    gMpa: TW_STEEL_G_MPA,
    ry: 1.1,
    rt: 1.1,
  },
  {
    id: 'A572Gr50',
    name: 'ASTM A572 Gr.50 / A992',
    standard: 'ASTM A572（t≤100mm 不折減 · Fy=3515 kgf/cm²）',
    fyMpa: 344.74, // 50 ksi = 3,515 kgf/cm²
    fuMpa: 448.16, // 65 ksi = 4,570 kgf/cm²
    eMpa: TW_STEEL_E_MPA,
    gMpa: TW_STEEL_G_MPA,
    ry: 1.1,
    rt: 1.1,
  },
  {
    id: 'A36',
    name: 'ASTM A36',
    standard: 'ASTM A36（t≤200mm 不折減 · Fy=2531 kgf/cm²）',
    fyMpa: 248.21, // 36 ksi = 2,531 kgf/cm²
    fuMpa: 399.9, // 58 ksi = 4,078 kgf/cm²
    eMpa: TW_STEEL_E_MPA,
    gMpa: TW_STEEL_G_MPA,
    ry: 1.5,
    rt: 1.2,
  },
  {
    id: 'SS400',
    name: 'SS400（一般結構用軋鋼）',
    standard: 'CNS 2473 / t≤16: 2498 · ≤40: 2396 · ≤100: 2192 kgf/cm²',
    fyMpa: 245,
    fuMpa: 400,
    eMpa: TW_STEEL_E_MPA,
    gMpa: TW_STEEL_G_MPA,
    ry: 1.3,
    rt: 1.2,
  },
];

/** 台灣常用 H 型鋼 (RH/BH) 與焊接箱型柱 (BOX) 斷面庫 */
export const STEEL_SECTIONS: SteelSectionCatalogItem[] = [
  // RH 熱軋 H 型鋼 (CNS 1490 / 東和鋼鐵・中龍鋼鐵標準規格)
  { id: 'RH-200x200x8x12', name: 'RH 200×200×8×12', category: 'RH', dMm: 200, bfMm: 200, twMm: 8, tfMm: 12, rMm: 13 },
  { id: 'RH-250x250x9x14', name: 'RH 250×250×9×14', category: 'RH', dMm: 250, bfMm: 250, twMm: 9, tfMm: 14, rMm: 16 },
  { id: 'RH-300x300x10x15', name: 'RH 300×300×10×15', category: 'RH', dMm: 300, bfMm: 300, twMm: 10, tfMm: 15, rMm: 18 },
  { id: 'RH-350x350x12x19', name: 'RH 350×350×12×19', category: 'RH', dMm: 350, bfMm: 350, twMm: 12, tfMm: 19, rMm: 20 },
  { id: 'RH-400x200x8x13', name: 'RH 400×200×8×13', category: 'RH', dMm: 400, bfMm: 200, twMm: 8, tfMm: 13, rMm: 16 },
  { id: 'RH-400x400x13x21', name: 'RH 400×400×13×21', category: 'RH', dMm: 400, bfMm: 400, twMm: 13, tfMm: 21, rMm: 22 },
  { id: 'RH-450x200x9x14', name: 'RH 450×200×9×14', category: 'RH', dMm: 450, bfMm: 200, twMm: 9, tfMm: 14, rMm: 18 },
  { id: 'RH-500x200x10x16', name: 'RH 500×200×10×16', category: 'RH', dMm: 500, bfMm: 200, twMm: 10, tfMm: 16, rMm: 20 },
  { id: 'RH-588x300x12x20', name: 'RH 588×300×12×20', category: 'RH', dMm: 588, bfMm: 300, twMm: 12, tfMm: 20, rMm: 24 },
  { id: 'RH-600x200x11x17', name: 'RH 600×200×11×17', category: 'RH', dMm: 600, bfMm: 200, twMm: 11, tfMm: 17, rMm: 22 },
  { id: 'RH-700x300x13x24', name: 'RH 700×300×13×24', category: 'RH', dMm: 700, bfMm: 300, twMm: 13, tfMm: 24, rMm: 28 },
  { id: 'RH-800x300x14x26', name: 'RH 800×300×14×26', category: 'RH', dMm: 800, bfMm: 300, twMm: 14, tfMm: 26, rMm: 28 },
  { id: 'RH-900x300x16x28', name: 'RH 900×300×16×28', category: 'RH', dMm: 900, bfMm: 300, twMm: 16, tfMm: 28, rMm: 28 },

  // BH 焊接組合 H 型鋼 (大梁 / 廠房剛架主梁)
  { id: 'BH-500x250x10x19', name: 'BH 500×250×10×19', category: 'BH', dMm: 500, bfMm: 250, twMm: 10, tfMm: 19, rMm: 0 },
  { id: 'BH-600x250x12x22', name: 'BH 600×250×12×22', category: 'BH', dMm: 600, bfMm: 250, twMm: 12, tfMm: 22, rMm: 0 },
  { id: 'BH-600x300x12x25', name: 'BH 600×300×12×25', category: 'BH', dMm: 600, bfMm: 300, twMm: 12, tfMm: 25, rMm: 0 },
  { id: 'BH-700x300x14x28', name: 'BH 700×300×14×28', category: 'BH', dMm: 700, bfMm: 300, twMm: 14, tfMm: 28, rMm: 0 },
  { id: 'BH-800x300x14x28', name: 'BH 800×300×14×28', category: 'BH', dMm: 800, bfMm: 300, twMm: 14, tfMm: 28, rMm: 0 },
  { id: 'BH-800x350x16x32', name: 'BH 800×350×16×32', category: 'BH', dMm: 800, bfMm: 350, twMm: 16, tfMm: 32, rMm: 0 },
  { id: 'BH-900x350x16x35', name: 'BH 900×350×16×35', category: 'BH', dMm: 900, bfMm: 350, twMm: 16, tfMm: 35, rMm: 0 },

  // BOX 焊接箱型柱 (台灣中高層鋼構耐震柱主流)
  { id: 'BOX-400x400x19', name: 'BOX 400×400×19', category: 'BOX', dMm: 400, bfMm: 400, twMm: 19, tfMm: 19, rMm: 0 },
  { id: 'BOX-450x450x22', name: 'BOX 450×450×22', category: 'BOX', dMm: 450, bfMm: 450, twMm: 22, tfMm: 22, rMm: 0 },
  { id: 'BOX-500x500x25', name: 'BOX 500×500×25', category: 'BOX', dMm: 500, bfMm: 500, twMm: 25, tfMm: 25, rMm: 0 },
  { id: 'BOX-550x550x28', name: 'BOX 550×550×28', category: 'BOX', dMm: 550, bfMm: 550, twMm: 28, tfMm: 28, rMm: 0 },
  { id: 'BOX-600x600x28', name: 'BOX 600×600×28', category: 'BOX', dMm: 600, bfMm: 600, twMm: 28, tfMm: 28, rMm: 0 },
  { id: 'BOX-600x600x32', name: 'BOX 600×600×32', category: 'BOX', dMm: 600, bfMm: 600, twMm: 32, tfMm: 32, rMm: 0 },
  { id: 'BOX-700x700x35', name: 'BOX 700×700×35', category: 'BOX', dMm: 700, bfMm: 700, twMm: 35, tfMm: 35, rMm: 0 },
  { id: 'BOX-800x800x40', name: 'BOX 800×800×40', category: 'BOX', dMm: 800, bfMm: 800, twMm: 40, tfMm: 40, rMm: 0 },

  // PIPE / CHS 圓形結構鋼管 (CNS 4435)
  { id: 'PIPE-216.3x8.2', name: 'PIPE Ø216.3×8.2', category: 'PIPE', dMm: 216.3, bfMm: 216.3, twMm: 8.2, tfMm: 8.2, rMm: 0 },
  { id: 'PIPE-318.5x10.3', name: 'PIPE Ø318.5×10.3', category: 'PIPE', dMm: 318.5, bfMm: 318.5, twMm: 10.3, tfMm: 10.3, rMm: 0 },
  { id: 'PIPE-406.4x12.7', name: 'PIPE Ø406.4×12.7', category: 'PIPE', dMm: 406.4, bfMm: 406.4, twMm: 12.7, tfMm: 12.7, rMm: 0 },
  { id: 'PIPE-508.0x16.0', name: 'PIPE Ø508×16', category: 'PIPE', dMm: 508, bfMm: 508, twMm: 16, tfMm: 16, rMm: 0 },

  // C 槽鋼 (CNS 1490)
  { id: 'C-150x75x6.5x10', name: 'C 150×75×6.5×10', category: 'C', dMm: 150, bfMm: 75, twMm: 6.5, tfMm: 10, rMm: 10 },
  { id: 'C-200x80x7.5x11', name: 'C 200×80×7.5×11', category: 'C', dMm: 200, bfMm: 80, twMm: 7.5, tfMm: 11, rMm: 12 },
  { id: 'C-250x90x9x13', name: 'C 250×90×9×13', category: 'C', dMm: 250, bfMm: 90, twMm: 9, tfMm: 13, rMm: 14 },

  // L 等邊角鋼 (CNS 1490)
  { id: 'L-75x75x6', name: 'L 75×75×6', category: 'L', dMm: 75, bfMm: 75, twMm: 6, tfMm: 6, rMm: 8 },
  { id: 'L-100x100x10', name: 'L 100×100×10', category: 'L', dMm: 100, bfMm: 100, twMm: 10, tfMm: 10, rMm: 10 },
  { id: 'L-150x150x12', name: 'L 150×150×12', category: 'L', dMm: 150, bfMm: 150, twMm: 12, tfMm: 12, rMm: 14 },

  // WT T 型鋼（由熱軋 H 型鋼剖切）
  { id: 'WT-200x200x8x13', name: 'WT 200×200×8×13', category: 'WT', dMm: 200, bfMm: 200, twMm: 8, tfMm: 13, rMm: 13 },
  { id: 'WT-250x200x10x16', name: 'WT 250×200×10×16', category: 'WT', dMm: 250, bfMm: 200, twMm: 10, tfMm: 16, rMm: 16 },
  { id: 'WT-300x300x12x20', name: 'WT 300×300×12×20', category: 'WT', dMm: 300, bfMm: 300, twMm: 12, tfMm: 20, rMm: 24 },
];

const TF_CM2_TO_MPA = 98.0665;
const KN_PER_TF_CATALOG = 9.80665;

export const BOLT_GRADES: BoltGradeSpec[] = [
  {
    id: 'F10T',
    name: 'F10T / S10T 高強度螺栓（台灣主流）',
    standard: 'CNS 11328 / CNS 12209（台灣 LRFD 表 10.3-2）',
    // 台灣 LRFD 表 10.3-2：拉力 7.50 tf/cm²、螺紋外剪力 5.00 tf/cm²、螺紋內剪力 4.00 tf/cm²
    fntMpa: Number((7.5 * TF_CM2_TO_MPA).toFixed(2)),
    fnvMpa: Number((5.0 * TF_CM2_TO_MPA).toFixed(2)),
    fnvThreadsInMpa: Number((4.0 * TF_CM2_TO_MPA).toFixed(2)),
    proofStressMpa: 700,
  },
  {
    id: 'A325',
    name: 'ASTM F3125 Gr. A325',
    standard: '台灣 LRFD 表 C10.3-2',
    fntMpa: Number((6.3 * TF_CM2_TO_MPA).toFixed(2)),
    fnvMpa: Number((4.2 * TF_CM2_TO_MPA).toFixed(2)),
    fnvThreadsInMpa: Number((3.36 * TF_CM2_TO_MPA).toFixed(2)),
    proofStressMpa: 580,
  },
  {
    id: 'A490',
    name: 'ASTM F3125 Gr. A490',
    standard: '台灣 LRFD 表 C10.3-2',
    fntMpa: Number((7.95 * TF_CM2_TO_MPA).toFixed(2)),
    fnvMpa: Number((5.25 * TF_CM2_TO_MPA).toFixed(2)),
    fnvThreadsInMpa: Number((4.2 * TF_CM2_TO_MPA).toFixed(2)),
    proofStressMpa: 725,
  },
];

/** 台灣 LRFD 表 10.3-1：F10T(S10T) 高強度螺栓最小預拉力 Tb (tf) */
export const TW_F10T_MIN_PRETENSION_TF: Record<number, number> = {
  12: 5.9,
  16: 10.6,
  20: 16.5,
  22: 19.9,
  24: 23.7,
  27: 30.0,
  30: 37.1,
};

/** 台灣 LRFD 表 C10.3-1：ASTM A325 / A490 螺栓最小預拉力參考 (tf) */
const TW_A325_MIN_PRETENSION_TF: Record<number, number> = {
  13: 5.4,
  16: 8.6,
  19: 12.7,
  22: 17.7,
  25: 23.2,
  28: 25.4,
  32: 32.2,
  35: 38.6,
  38: 46.8,
};

const TW_A490_MIN_PRETENSION_TF: Record<number, number> = {
  13: 6.8,
  16: 10.9,
  19: 15.9,
  22: 22.2,
  25: 29.1,
  28: 36.3,
  32: 46.3,
  35: 54.9,
  38: 67.2,
};

/** 依台灣鋼構規範表 10.3-2 / 表 C10.3-2 回傳螺栓標稱拉力與剪力應力強度 (MPa) */
export function getBoltStrengthForCode(
  id: string
): { fntMpa: number; fnvMpa: number; fnvThreadsInMpa: number } {
  const base = getBoltGrade(id);
  // 台灣 LRFD 表 10.3-2 & 表 C10.3-2 (tf/cm² → MPa)
  if (base.id === 'F10T') {
    return {
      fntMpa: 7.5 * TF_CM2_TO_MPA,
      fnvMpa: 5.0 * TF_CM2_TO_MPA,
      fnvThreadsInMpa: 4.0 * TF_CM2_TO_MPA,
    };
  }
  if (base.id === 'A325') {
    return {
      fntMpa: 6.3 * TF_CM2_TO_MPA,
      fnvMpa: 4.2 * TF_CM2_TO_MPA,
      fnvThreadsInMpa: 3.36 * TF_CM2_TO_MPA,
    };
  }
  if (base.id === 'A490') {
    return {
      fntMpa: 7.95 * TF_CM2_TO_MPA,
      fnvMpa: 5.25 * TF_CM2_TO_MPA,
      fnvThreadsInMpa: 4.2 * TF_CM2_TO_MPA,
    };
  }
  return {
    fntMpa: base.fntMpa,
    fnvMpa: base.fnvMpa,
    fnvThreadsInMpa: base.fnvThreadsInMpa,
  };
}

/** 計算高強度螺栓最小預拉力 Tb (kN)：依台灣 LRFD 表 10.3-1 / C10.3-1 */
export function getBoltMinPretensionKN(
  id: string,
  diaMm: number
): number {
  const grade = getBoltGrade(id);
  if (grade.id === 'F10T' && TW_F10T_MIN_PRETENSION_TF[diaMm] !== undefined) {
    return TW_F10T_MIN_PRETENSION_TF[diaMm] * KN_PER_TF_CATALOG;
  }
  if (grade.id === 'A325' && TW_A325_MIN_PRETENSION_TF[diaMm] !== undefined) {
    return TW_A325_MIN_PRETENSION_TF[diaMm] * KN_PER_TF_CATALOG;
  }
  if (grade.id === 'A490' && TW_A490_MIN_PRETENSION_TF[diaMm] !== undefined) {
    return TW_A490_MIN_PRETENSION_TF[diaMm] * KN_PER_TF_CATALOG;
  }
  const abMm2 = (Math.PI * diaMm * diaMm) / 4;
  return (grade.proofStressMpa * 0.75 * abMm2) / 1000;
}

/** 台灣 LRFD 表 10.3-7 標準型螺栓孔最小邊距 (mm) */
export function getTwBoltMinEdgeDistMm(diaMm: number): {
  rolledOrThermal: number;
  sheared: number;
} {
  const table: Record<number, { rolledOrThermal: number; sheared: number }> = {
    13: { rolledOrThermal: 19.0, sheared: 22.0 },
    16: { rolledOrThermal: 22.0, sheared: 28.5 },
    20: { rolledOrThermal: 25.0, sheared: 32.0 },
    22: { rolledOrThermal: 28.5, sheared: 38.0 },
    24: { rolledOrThermal: 32.0, sheared: 44.5 },
    27: { rolledOrThermal: 38.0, sheared: 50.0 },
    30: { rolledOrThermal: 41.0, sheared: 57.0 },
  };
  if (table[diaMm]) return table[diaMm];
  return {
    rolledOrThermal: Math.ceil(1.25 * diaMm),
    sheared: Math.ceil(1.75 * diaMm),
  };
}

export const BOLT_DIAMETERS_MM = [16, 20, 22, 24, 27, 30] as const;

export const WELD_ELECTRODES: WeldElectrodeSpec[] = [
  { id: 'E70XX', name: 'E70XX (4900 kgf/cm² · 台灣表10.2-5 常用)', fexxMpa: 4.9 * TF_CM2_TO_MPA },
  { id: 'E80XX', name: 'E80XX (5600 kgf/cm² · SM570M 高強度鋼)', fexxMpa: 5.6 * TF_CM2_TO_MPA },
];

export const ANCHOR_ROD_GRADES: AnchorRodGradeSpec[] = [
  { id: 'F1554-36', name: 'ASTM F1554 Gr.36', standard: '36/58 ksi · Fy=2531 / Fu=4078 kgf/cm²', fyMpa: 248.21, fuMpa: 399.9 },
  { id: 'F1554-55', name: 'ASTM F1554 Gr.55', standard: '55/75 ksi · Fy=3867 / Fu=5273 kgf/cm²', fyMpa: 379.21, fuMpa: 517.11 },
  { id: 'F1554-105', name: 'ASTM F1554 Gr.105', standard: '105/125 ksi · Fy=7383 / Fu=8788 kgf/cm²', fyMpa: 723.95, fuMpa: 861.84 },
  { id: 'ABR490', name: 'ABR490 / SN490B 錨栓圓鋼（隨徑折減）', standard: 'JIS G3138 · Fy=3314(≤40)/3008(>40) · Fu=4997 kgf/cm²', fyMpa: 325, fuMpa: 490 },
  { id: 'ABR400', name: 'ABR400 / SS400 錨栓圓鋼（隨徑折減）', standard: 'JIS G3138 · Fy=2396(≤40)/2192(>40) · Fu=4079 kgf/cm²', fyMpa: 235, fuMpa: 400 },
  { id: 'SCM435-8.8', name: 'SCM435 / ISO 8.8 級合金鋼錨栓', standard: 'CNS 4426 8.8級 · Fy=6526 / Fu=8158 kgf/cm²', fyMpa: 640, fuMpa: 800 },
  { id: 'A307', name: 'ASTM A307 基礎螺桿（無預力）', standard: '§10.10.1 · Fy=2531 / Fu=4218 kgf/cm²', fyMpa: 248.21, fuMpa: 413.69 },
  { id: 'A449', name: 'ASTM A449 高強度錨栓（隨徑折減）', standard: '§10.10.1 · Fu=8400(≤25)/7350(≤38)/6300(>38) kgf/cm²', fyMpa: 558.48, fuMpa: 7.35 * TF_CM2_TO_MPA },
  { id: 'CNS-3.6', name: 'CNS 4426 B2246 (3.6 級)', standard: '§10.10.1 · Fy=1835 / Fu=3059 kgf/cm²', fyMpa: 180, fuMpa: 300 },
];

export const ANCHOR_DIAMETERS_MM = [20, 24, 27, 30, 36, 42, 48, 56, 64] as const;

export function getSteelMaterial(id: string): SteelMaterialGrade {
  return STEEL_MATERIALS.find((m) => m.id === id) ?? STEEL_MATERIALS[0];
}

/** 依 CNS 13812 / CNS 2947 / CNS 2473 與台灣鋼構規範表 1.1 考慮鋼板厚度折減後之有效鋼材強度 */
export function getEffectivePlateSteelMaterial(
  id: string,
  thicknessMm: number
): SteelMaterialGrade & { thicknessReduced: boolean; thicknessNote: string } {
  const base = getSteelMaterial(id);
  const t = Math.max(thicknessMm, 1);
  if (base.id === 'SN490B') {
    if (t > 40) {
      return {
        ...base,
        fyMpa: 295,
        thicknessReduced: true,
        thicknessNote: `CNS 13812 厚板 (40 < t=${t}mm ≤ 100mm) Fy 折減為 3,008 kgf/cm²`,
      };
    }
    return { ...base, fyMpa: 325, thicknessReduced: false, thicknessNote: `CNS 13812 (t=${t}mm ≤ 40mm)` };
  }
  if (base.id === 'SN400B') {
    if (t > 40) {
      return {
        ...base,
        fyMpa: 215,
        thicknessReduced: true,
        thicknessNote: `CNS 13812 厚板 (40 < t=${t}mm ≤ 100mm) Fy 折減為 2,192 kgf/cm²`,
      };
    }
    return { ...base, fyMpa: 235, thicknessReduced: false, thicknessNote: `CNS 13812 (t=${t}mm ≤ 40mm)` };
  }
  if (base.id === 'SS400') {
    if (t > 40) {
      return {
        ...base,
        fyMpa: 215,
        thicknessReduced: true,
        thicknessNote: `CNS 2473 厚板 (40 < t=${t}mm ≤ 100mm) Fy 折減為 2,192 kgf/cm²`,
      };
    }
    if (t > 16) {
      return {
        ...base,
        fyMpa: 235,
        thicknessReduced: true,
        thicknessNote: `CNS 2473 中厚板 (16 < t=${t}mm ≤ 40mm) Fy 折減為 2,396 kgf/cm²`,
      };
    }
    return { ...base, fyMpa: 245, thicknessReduced: false, thicknessNote: `CNS 2473 (t=${t}mm ≤ 16mm)` };
  }
  if (base.id === 'SM570M') {
    if (t > 75) {
      return {
        ...base,
        fyMpa: 420,
        thicknessReduced: true,
        thicknessNote: `CNS 2947 特厚板 (75 < t=${t}mm ≤ 100mm) Fy 折減為 4,283 kgf/cm²`,
      };
    }
    if (t > 40) {
      return {
        ...base,
        fyMpa: 430,
        thicknessReduced: true,
        thicknessNote: `CNS 2947 厚板 (40 < t=${t}mm ≤ 75mm) Fy 折減為 4,385 kgf/cm²`,
      };
    }
    if (t <= 16) {
      return { ...base, fyMpa: 460, thicknessReduced: false, thicknessNote: `CNS 2947 (t=${t}mm ≤ 16mm)` };
    }
    return { ...base, fyMpa: 450, thicknessReduced: false, thicknessNote: `CNS 2947 (16 < t=${t}mm ≤ 40mm)` };
  }
  return { ...base, thicknessReduced: false, thicknessNote: `${base.id}（規範板厚範圍不折減）` };
}

export function getSteelSectionItem(id: string): SteelSectionCatalogItem {
  return STEEL_SECTIONS.find((s) => s.id === id) ?? STEEL_SECTIONS[8];
}

export function getBoltGrade(id: string): BoltGradeSpec {
  return BOLT_GRADES.find((b) => b.id === id) ?? BOLT_GRADES[0];
}

export function getWeldElectrode(id: string): WeldElectrodeSpec {
  return WELD_ELECTRODES.find((w) => w.id === id) ?? WELD_ELECTRODES[0];
}

export function getAnchorRodGrade(id: string): AnchorRodGradeSpec {
  return ANCHOR_ROD_GRADES.find((a) => a.id === id) ?? ANCHOR_ROD_GRADES[1];
}

/** 依台灣 LRFD §10.10.1 解說、表 C10.3-2 及 JIS G3138 取得考慮直徑效應之錨栓材料強度 (MPa) */
export function getAnchorRodEffectiveStrength(
  id: string,
  diaMm: number
): AnchorRodGradeSpec {
  const base = getAnchorRodGrade(id);
  if (base.id === 'A449') {
    // 台灣 LRFD §10.10.1 解說：A449 標稱抗拉強度隨直徑減小：
    // M6–M25: 8.4 tonf/cm² (Fy=92 ksi ≈ 634 MPa), M27–M38: 7.35 tonf/cm² (Fy=81 ksi ≈ 558 MPa), M40–M75: 6.3 tonf/cm² (Fy=58 ksi ≈ 400 MPa)
    if (diaMm <= 25) {
      return { ...base, fyMpa: 634.32, fuMpa: 8.4 * TF_CM2_TO_MPA };
    }
    if (diaMm <= 38) {
      return { ...base, fyMpa: 558.48, fuMpa: 7.35 * TF_CM2_TO_MPA };
    }
    return { ...base, fyMpa: 399.9, fuMpa: 6.3 * TF_CM2_TO_MPA };
  }
  if (base.id === 'ABR490') {
    // JIS G3138 ABR490 / CNS 13812 SN490B 圓鋼：d ≤ 40mm Fy=325 MPa；d > 40mm Fy=295 MPa
    return { ...base, fyMpa: diaMm > 40 ? 295 : 325, fuMpa: 490 };
  }
  if (base.id === 'ABR400') {
    // JIS G3138 ABR400 / CNS 2473 SS400 圓鋼：d ≤ 40mm Fy=235 MPa；d > 40mm Fy=215 MPa
    return { ...base, fyMpa: diaMm > 40 ? 215 : 235, fuMpa: 400 };
  }
  return base;
}

/**
 * 精確計算 H 型鋼 (RH/BH) 與焊接箱型柱 (BOX) 之幾何斷面性質
 */
export function computeSectionProperties(params: {
  name: string;
  category: SteelSectionCategory;
  dMm: number;
  bfMm: number;
  twMm: number;
  tfMm: number;
  rMm: number;
}): ComputedSectionProps {
  const d = Math.max(params.dMm, 40);
  const bf = Math.max(params.bfMm, 40);
  const tw = Math.max(params.twMm, 3);
  const tf = Math.max(params.tfMm, 3);
  const r = Math.max(params.rMm, 0);

  if (params.category === 'BOX') {
    const t = tw;
    const tfEff = tf;
    const hi = Math.max(d - 2 * tfEff, 10);
    const bi = Math.max(bf - 2 * t, 10);

    const areaMm2 = d * bf - hi * bi;
    const ixMm4 = (bf * Math.pow(d, 3) - bi * Math.pow(hi, 3)) / 12;
    const iyMm4 = (d * Math.pow(bf, 3) - hi * Math.pow(bi, 3)) / 12;
    const sxMm3 = ixMm4 / (d / 2);
    const syMm3 = iyMm4 / (bf / 2);
    const zxMm3 = (bf * d * d - bi * hi * hi) / 4;
    const zyMm3 = (d * bf * bf - hi * bi * bi) / 4;
    const rxMm = Math.sqrt(ixMm4 / areaMm2);
    const ryMm = Math.sqrt(iyMm4 / areaMm2);

    // Closed thin-walled Bredt torsional constant J = 4 * Am^2 / (2*(bm/tf + hm/tw))
    const bm = bf - t;
    const hm = d - tfEff;
    const am = bm * hm;
    const jMm4 = (4 * am * am) / (2 * (bm / tfEff + hm / t));
    const cwMm6 = 0; // Closed box section warping constant is negligible
    const hoMm = hm;
    const rtsMm = Math.sqrt(Math.sqrt(iyMm4 * (ixMm4 / 4)) / sxMm3);

    // 銲接組合箱型柱平板淨寬厚比（台灣 LRFD 表 4.5-1）
    const flangeSlenderness = bi / tfEff;
    const webSlenderness = hi / t;

    return {
      name: params.name,
      category: 'BOX',
      dMm: d,
      bfMm: bf,
      twMm: t,
      tfMm: tfEff,
      rMm: r,
      areaMm2,
      weightKgPerM: (areaMm2 / 1e6) * 7850,
      ixMm4,
      iyMm4,
      sxMm3,
      syMm3,
      zxMm3,
      zyMm3,
      rxMm,
      ryMm,
      jMm4,
      cwMm6,
      rtsMm,
      hoMm,
      flangeSlenderness,
      webSlenderness,
    };
  }

  if (params.category === 'PIPE') {
    const D = d;
    const t = Math.min(tw, D / 2 - 1);
    const Di = Math.max(D - 2 * t, 2);
    const areaMm2 = (Math.PI / 4) * (D * D - Di * Di);
    const ixMm4 = (Math.PI / 64) * (Math.pow(D, 4) - Math.pow(Di, 4));
    const iyMm4 = ixMm4;
    const sxMm3 = ixMm4 / (D / 2);
    const syMm3 = sxMm3;
    const zxMm3 = (Math.pow(D, 3) - Math.pow(Di, 3)) / 6;
    const zyMm3 = zxMm3;
    const rxMm = Math.sqrt(ixMm4 / areaMm2);
    const ryMm = rxMm;
    const jMm4 = 2 * ixMm4;
    const dOverT = D / t;
    return {
      name: params.name,
      category: 'PIPE',
      dMm: D,
      bfMm: D,
      twMm: t,
      tfMm: t,
      rMm: 0,
      areaMm2,
      weightKgPerM: (areaMm2 / 1e6) * 7850,
      ixMm4,
      iyMm4,
      sxMm3,
      syMm3,
      zxMm3,
      zyMm3,
      rxMm,
      ryMm,
      jMm4,
      cwMm6: 0,
      rtsMm: rxMm,
      hoMm: D - t,
      flangeSlenderness: dOverT,
      webSlenderness: dOverT,
    };
  }

  if (params.category === 'C') {
    const hw = Math.max(d - 2 * tf, 10);
    const areaMm2 = 2 * bf * tf + hw * tw;
    const xBar = (2 * bf * tf * (bf / 2) + hw * tw * (tw / 2)) / areaMm2;
    const ixMm4 = 2 * ((bf * Math.pow(tf, 3)) / 12 + bf * tf * Math.pow((d - tf) / 2, 2)) + (tw * Math.pow(hw, 3)) / 12;
    const iyMm4 =
      2 * ((tf * Math.pow(bf, 3)) / 12 + bf * tf * Math.pow(bf / 2 - xBar, 2)) +
      (hw * Math.pow(tw, 3)) / 12 +
      hw * tw * Math.pow(xBar - tw / 2, 2);
    const sxMm3 = ixMm4 / (d / 2);
    const syMm3 = iyMm4 / Math.max(bf - xBar, xBar);
    const zxMm3 = bf * tf * (d - tf) + (tw * hw * hw) / 4;
    const zyMm3 = syMm3 * 1.45;
    const rxMm = Math.sqrt(ixMm4 / areaMm2);
    const ryMm = Math.sqrt(iyMm4 / areaMm2);
    const hoMm = d - tf;
    const jMm4 = (2 * bf * Math.pow(tf, 3) + hw * Math.pow(tw, 3)) / 3;
    const cwMm6 = (iyMm4 * hoMm * hoMm) / 4;
    const rtsMm = Math.sqrt(Math.sqrt(iyMm4 * cwMm6) / sxMm3);
    return {
      name: params.name,
      category: 'C',
      dMm: d,
      bfMm: bf,
      twMm: tw,
      tfMm: tf,
      rMm: r,
      areaMm2,
      weightKgPerM: (areaMm2 / 1e6) * 7850,
      ixMm4,
      iyMm4,
      sxMm3,
      syMm3,
      zxMm3,
      zyMm3,
      rxMm,
      ryMm,
      jMm4,
      cwMm6,
      rtsMm,
      hoMm,
      flangeSlenderness: bf / tf, // 表 4.5-1：槽鋼翼板 b 取全寬
      webSlenderness: Math.max(d - 2 * (tf + r), 10) / tw,
    };
  }

  if (params.category === 'L') {
    const t = tw;
    const areaMm2 = (d + bf - t) * t;
    const yBar = (bf * t * (t / 2) + (d - t) * t * (t + (d - t) / 2)) / areaMm2;
    const xBar = (d * t * (t / 2) + (bf - t) * t * (t + (bf - t) / 2)) / areaMm2;
    const ixMm4 =
      (bf * Math.pow(t, 3)) / 12 +
      bf * t * Math.pow(yBar - t / 2, 2) +
      (t * Math.pow(d - t, 3)) / 12 +
      (d - t) * t * Math.pow(t + (d - t) / 2 - yBar, 2);
    const iyMm4 =
      (d * Math.pow(t, 3)) / 12 +
      d * t * Math.pow(xBar - t / 2, 2) +
      (t * Math.pow(bf - t, 3)) / 12 +
      (bf - t) * t * Math.pow(t + (bf - t) / 2 - xBar, 2);
    const sxMm3 = ixMm4 / Math.max(d - yBar, yBar);
    const syMm3 = iyMm4 / Math.max(bf - xBar, xBar);
    const rxMm = Math.sqrt(ixMm4 / areaMm2);
    const ryMm = Math.sqrt(iyMm4 / areaMm2) * 0.62; // 近似最小主軸迴轉半徑 rz
    const jMm4 = ((d + bf - t) * Math.pow(t, 3)) / 3;
    return {
      name: params.name,
      category: 'L',
      dMm: d,
      bfMm: bf,
      twMm: t,
      tfMm: t,
      rMm: r,
      areaMm2,
      weightKgPerM: (areaMm2 / 1e6) * 7850,
      ixMm4,
      iyMm4,
      sxMm3,
      syMm3,
      zxMm3: sxMm3 * 1.5,
      zyMm3: syMm3 * 1.5,
      rxMm,
      ryMm,
      jMm4,
      cwMm6: 0,
      rtsMm: ryMm,
      hoMm: d - t,
      flangeSlenderness: Math.max(d, bf) / t,
      webSlenderness: Math.max(d, bf) / t,
    };
  }

  if (params.category === 'WT') {
    const hw = Math.max(d - tf, 10);
    const areaMm2 = bf * tf + hw * tw;
    const yTop = (bf * tf * (tf / 2) + hw * tw * (tf + hw / 2)) / areaMm2;
    const ixMm4 =
      (bf * Math.pow(tf, 3)) / 12 +
      bf * tf * Math.pow(yTop - tf / 2, 2) +
      (tw * Math.pow(hw, 3)) / 12 +
      hw * tw * Math.pow(tf + hw / 2 - yTop, 2);
    const iyMm4 = (tf * Math.pow(bf, 3)) / 12 + (hw * Math.pow(tw, 3)) / 12;
    const sxMm3 = ixMm4 / Math.max(d - yTop, yTop);
    const syMm3 = iyMm4 / (bf / 2);
    const rxMm = Math.sqrt(ixMm4 / areaMm2);
    const ryMm = Math.sqrt(iyMm4 / areaMm2);
    const jMm4 = (bf * Math.pow(tf, 3) + hw * Math.pow(tw, 3)) / 3;
    return {
      name: params.name,
      category: 'WT',
      dMm: d,
      bfMm: bf,
      twMm: tw,
      tfMm: tf,
      rMm: r,
      areaMm2,
      weightKgPerM: (areaMm2 / 1e6) * 7850,
      ixMm4,
      iyMm4,
      sxMm3,
      syMm3,
      zxMm3: sxMm3 * 1.5,
      zyMm3: (tf * bf * bf) / 4 + (hw * tw * tw) / 4,
      rxMm,
      ryMm,
      jMm4,
      cwMm6: 0,
      rtsMm: ryMm,
      hoMm: d - tf,
      flangeSlenderness: bf / (2 * tf),
      webSlenderness: d / tw, // 表 4.5-1：T 型鋼腹板 d/t
    };
  }

  // Wide-flange H-section (RH / BH)
  const hw = Math.max(d - 2 * tf, 10);
  const filletArea = params.category === 'RH' && r > 0 ? (4 - Math.PI) * r * r : 0;
  const areaMm2 = 2 * bf * tf + hw * tw + filletArea;

  const ixFlanges = 2 * ((bf * Math.pow(tf, 3)) / 12 + bf * tf * Math.pow((d - tf) / 2, 2));
  const ixWeb = (tw * Math.pow(hw, 3)) / 12;
  const ixMm4 = ixFlanges + ixWeb;

  const iyFlanges = 2 * ((tf * Math.pow(bf, 3)) / 12);
  const iyWeb = (hw * Math.pow(tw, 3)) / 12;
  const iyMm4 = iyFlanges + iyWeb;

  const sxMm3 = ixMm4 / (d / 2);
  const syMm3 = iyMm4 / (bf / 2);

  const zxMm3 = bf * tf * (d - tf) + (tw * hw * hw) / 4;
  const zyMm3 = (tf * bf * bf) / 2 + (hw * tw * tw) / 4;

  const rxMm = Math.sqrt(ixMm4 / areaMm2);
  const ryMm = Math.sqrt(iyMm4 / areaMm2);

  const hoMm = d - tf;
  // I/H 型鋼聖維南扭轉常數 J
  const jMm4 = (2 * bf * Math.pow(tf, 3) + (d - 2 * tf) * Math.pow(tw, 3)) / 3;
  // 翹曲常數 Cw = Iy * ho^2 / 4
  const cwMm6 = (iyMm4 * hoMm * hoMm) / 4;
  // 有效側向扭轉迴轉半徑 r_ts
  const rtsMm = Math.sqrt(Math.sqrt(iyMm4 * cwMm6) / sxMm3);

  const hClear = Math.max(d - 2 * (tf + r), 10);
  const flangeSlenderness = bf / (2 * tf);
  const webSlenderness = hClear / tw;

  return {
    name: params.name,
    category: params.category,
    dMm: d,
    bfMm: bf,
    twMm: tw,
    tfMm: tf,
    rMm: r,
    areaMm2,
    weightKgPerM: (areaMm2 / 1e6) * 7850,
    ixMm4,
    iyMm4,
    sxMm3,
    syMm3,
    zxMm3,
    zyMm3,
    rxMm,
    ryMm,
    jMm4,
    cwMm6,
    rtsMm,
    hoMm,
    flangeSlenderness,
    webSlenderness,
  };
}
