import type {
  AnchorRodGradeSpec,
  BoltGradeSpec,
  ComputedSectionProps,
  SteelMaterialGrade,
  SteelSectionCatalogItem,
  SteelSectionCategory,
  WeldElectrodeSpec,
} from '../types/steel';

/** 台灣常用結構鋼材規範 (CNS 13812 / JIS G3136 / ASTM) */
export const STEEL_MATERIALS: SteelMaterialGrade[] = [
  {
    id: 'SN490B',
    name: 'SN490B（建築結構用耐震鋼）',
    standard: 'CNS 13812 / 台灣鋼構最常用',
    fyMpa: 325,
    fuMpa: 490,
    eMpa: 204000,
    gMpa: 78500,
    ry: 1.1,
    rt: 1.1,
  },
  {
    id: 'SN400B',
    name: 'SN400B（建築結構用鋼）',
    standard: 'CNS 13812',
    fyMpa: 235,
    fuMpa: 400,
    eMpa: 204000,
    gMpa: 78500,
    ry: 1.3,
    rt: 1.2,
  },
  {
    id: 'SM570M',
    name: 'SM570M（高強度焊接結構鋼）',
    standard: 'CNS 2947 / 高層柱常用',
    fyMpa: 450,
    fuMpa: 570,
    eMpa: 204000,
    gMpa: 78500,
    ry: 1.1,
    rt: 1.1,
  },
  {
    id: 'A572Gr50',
    name: 'ASTM A572 Gr.50 / A992',
    standard: 'AISC 360 / 341',
    fyMpa: 345,
    fuMpa: 450,
    eMpa: 200000,
    gMpa: 77200,
    ry: 1.1,
    rt: 1.1,
  },
  {
    id: 'A36',
    name: 'ASTM A36',
    standard: 'AISC 360',
    fyMpa: 250,
    fuMpa: 400,
    eMpa: 200000,
    gMpa: 77200,
    ry: 1.5,
    rt: 1.2,
  },
  {
    id: 'SS400',
    name: 'SS400（一般結構用軋鋼）',
    standard: 'CNS 2473 / 次梁與接合板',
    fyMpa: 245,
    fuMpa: 400,
    eMpa: 204000,
    gMpa: 78500,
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
    name: 'ASTM F3125 Gr. A325 (Group A)',
    standard: 'AISC 360 Table J3.2 / 台灣 LRFD 表 C10.3-2',
    fntMpa: 620,
    fnvMpa: 469,
    fnvThreadsInMpa: 372,
    proofStressMpa: 580,
  },
  {
    id: 'A490',
    name: 'ASTM F3125 Gr. A490 (Group B)',
    standard: 'AISC 360 Table J3.2 / 台灣 LRFD 表 C10.3-2',
    fntMpa: 780,
    fnvMpa: 579,
    fnvThreadsInMpa: 469,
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

/** 依設計規範回傳螺栓標稱拉力與剪力應力強度 (MPa) */
export function getBoltStrengthForCode(
  id: string,
  code: 'TW_STEEL' | 'AISC_360'
): { fntMpa: number; fnvMpa: number; fnvThreadsInMpa: number } {
  const base = getBoltGrade(id);
  if (code === 'TW_STEEL') {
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
  }
  return {
    fntMpa: base.fntMpa,
    fnvMpa: base.fnvMpa,
    fnvThreadsInMpa: base.fnvThreadsInMpa,
  };
}

/** 計算高強度螺栓最小預拉力 Tb (kN)：台灣規範優先查表 10.3-1 / C10.3-1 */
export function getBoltMinPretensionKN(
  id: string,
  diaMm: number,
  code: 'TW_STEEL' | 'AISC_360'
): number {
  const grade = getBoltGrade(id);
  if (code === 'TW_STEEL') {
    if (grade.id === 'F10T' && TW_F10T_MIN_PRETENSION_TF[diaMm] !== undefined) {
      return TW_F10T_MIN_PRETENSION_TF[diaMm] * KN_PER_TF_CATALOG;
    }
    if (grade.id === 'A325' && TW_A325_MIN_PRETENSION_TF[diaMm] !== undefined) {
      return TW_A325_MIN_PRETENSION_TF[diaMm] * KN_PER_TF_CATALOG;
    }
    if (grade.id === 'A490' && TW_A490_MIN_PRETENSION_TF[diaMm] !== undefined) {
      return TW_A490_MIN_PRETENSION_TF[diaMm] * KN_PER_TF_CATALOG;
    }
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
  { id: 'E70XX', name: 'E70XX (485 MPa · SN400B/SN490B 常用)', fexxMpa: 485 },
  { id: 'E80XX', name: 'E80XX (550 MPa · SM570M 高強度鋼)', fexxMpa: 550 },
];

export const ANCHOR_ROD_GRADES: AnchorRodGradeSpec[] = [
  { id: 'F1554-36', name: 'ASTM F1554 Gr.36 / SS400', standard: 'Fy=248 / Fu=400 MPa', fyMpa: 248, fuMpa: 400 },
  { id: 'F1554-55', name: 'ASTM F1554 Gr.55 / SN490B', standard: 'Fy=380 / Fu=517 MPa', fyMpa: 380, fuMpa: 517 },
  { id: 'F1554-105', name: 'ASTM F1554 Gr.105 / SCM435', standard: 'Fy=724 / Fu=862 MPa', fyMpa: 724, fuMpa: 862 },
];

export const ANCHOR_DIAMETERS_MM = [24, 27, 30, 36, 42, 48, 56, 64] as const;

export function getSteelMaterial(id: string): SteelMaterialGrade {
  return STEEL_MATERIALS.find((m) => m.id === id) ?? STEEL_MATERIALS[0];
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

    // Clear flat width-to-thickness ratios for welded built-up BOX (AISC Table B4.1)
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
  // Torsional constant J for I/H-shapes (AISC)
  const jMm4 = (2 * bf * Math.pow(tf, 3) + (d - 2 * tf) * Math.pow(tw, 3)) / 3;
  // Warping constant Cw = Iy * ho^2 / 4
  const cwMm6 = (iyMm4 * hoMm * hoMm) / 4;
  // r_ts (AISC Eq. F2-7)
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
