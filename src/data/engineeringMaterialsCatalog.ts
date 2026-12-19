import {
  ANCHOR_ROD_GRADES,
  BOLT_GRADES,
  STEEL_MATERIALS,
  STEEL_SECTIONS,
  WELD_ELECTRODES,
  computeSectionProperties,
} from '../modules/steel/data/steelCatalog';
import type { ComputedSectionProps, SteelSectionCategory } from '../modules/steel/types/steel';

export {
  ANCHOR_ROD_GRADES,
  BOLT_GRADES,
  STEEL_MATERIALS,
  STEEL_SECTIONS,
  WELD_ELECTRODES,
};

export const KG_CM2_PER_MPA = 10.197162; // 1 MPa = 10.197 kgf/cm²
export const MPA_PER_KG_CM2 = 0.0980665; // 1 kgf/cm² = 0.0980665 MPa
export const REBAR_E_MPA = 200_000; // CNS / ACI 318: Es = 200,000 MPa (≈ 2.04 × 10⁶ kgf/cm²)
export const REBAR_E_KGF_CM2 = 2_040_000;

export type LookupUnitSystem = 'si' | 'tw';

export interface RebarGradeSpec {
  id: string;
  label: string;
  standard: string;
  fyMpa: number;
  fuMinMpa: number;
  fyKgfCm2: number;
  fuMinKgfCm2: number;
  elongationMinPct: number;
  weldable: boolean;
  usage: string;
  note: string;
}

/** 台灣 CNS 560 鋼筋混凝土用鋼筋強度對照表 */
export const CNS_REBAR_GRADES: RebarGradeSpec[] = [
  {
    id: 'SD280',
    label: 'SD280',
    standard: 'CNS 560',
    fyMpa: 280,
    fuMinMpa: 450,
    fyKgfCm2: 2800,
    fuMinKgfCm2: 4500,
    elongationMinPct: 18,
    weldable: false,
    usage: '一般箍筋、繫筋、溫度收縮筋',
    note: '不可直接銲接（須預熱或改用 SD280W）',
  },
  {
    id: 'SD280W',
    label: 'SD280W',
    standard: 'CNS 560',
    fyMpa: 280,
    fuMinMpa: 420,
    fyKgfCm2: 2800,
    fuMinKgfCm2: 4200,
    elongationMinPct: 20,
    weldable: true,
    usage: '可銲箍筋、繫筋、板筋、剪力牆分布筋',
    note: '碳當量受控，耐震細部首選',
  },
  {
    id: 'SD420',
    label: 'SD420',
    standard: 'CNS 560',
    fyMpa: 420,
    fuMinMpa: 620,
    fyKgfCm2: 4200,
    fuMinKgfCm2: 6200,
    elongationMinPct: 14,
    weldable: false,
    usage: '一般非耐震梁柱主筋、基礎筋',
    note: '常用於 D19(#6) 以上主筋（不可直接銲接）',
  },
  {
    id: 'SD420W',
    label: 'SD420W',
    standard: 'CNS 560',
    fyMpa: 420,
    fuMinMpa: 550,
    fyKgfCm2: 4200,
    fuMinKgfCm2: 5500,
    elongationMinPct: 16,
    weldable: true,
    usage: '耐震梁柱主筋、剪力牆邊界構材主筋',
    note: '台灣耐震設計主流；上限降伏 fy,max = 540 MPa',
  },
  {
    id: 'SD490',
    label: 'SD490',
    standard: 'CNS 560',
    fyMpa: 490,
    fuMinMpa: 620,
    fyKgfCm2: 4900,
    fuMinKgfCm2: 6200,
    elongationMinPct: 12,
    weldable: false,
    usage: '高層建築大跨梁／受壓柱主筋、剪力筋',
    note: '須檢核延伸率與續接器等級',
  },
  {
    id: 'SD550W',
    label: 'SD550W',
    standard: 'CNS 560（高強度）',
    fyMpa: 550,
    fuMinMpa: 690,
    fyKgfCm2: 5500,
    fuMinKgfCm2: 6900,
    elongationMinPct: 12,
    weldable: true,
    usage: '高層 RC 柱主筋、高強度圍束箍筋',
    note: '可降低鋼筋擁擠度，須採高強度混凝土搭配',
  },
  {
    id: 'SD690',
    label: 'SD690',
    standard: 'CNS 560 / SA級',
    fyMpa: 690,
    fuMinMpa: 830,
    fyKgfCm2: 6900,
    fuMinKgfCm2: 8300,
    elongationMinPct: 10,
    weldable: false,
    usage: '超高層 RC 柱橫向圍束箍筋（fyt）',
    note: '限依規範上限檢核剪力與圍束應力',
  },
];

export interface RebarSizeSpec {
  id: string;
  cnsName: string; // e.g. D10
  usName: string; // e.g. #3
  diameterMm: number;
  areaCm2: number;
  areaMm2: number;
  weightKgPerM: number;
  perimeterCm: number;
}

/** CNS 560 竹節鋼筋標稱尺寸、斷面積與單位重對照表 */
export const CNS_REBAR_SIZES: RebarSizeSpec[] = [
  { id: 'D10', cnsName: 'D10', usName: '#3', diameterMm: 9.53, areaCm2: 0.7133, areaMm2: 71.33, weightKgPerM: 0.560, perimeterCm: 2.99 },
  { id: 'D13', cnsName: 'D13', usName: '#4', diameterMm: 12.70, areaCm2: 1.267, areaMm2: 126.7, weightKgPerM: 0.994, perimeterCm: 3.99 },
  { id: 'D16', cnsName: 'D16', usName: '#5', diameterMm: 15.88, areaCm2: 1.986, areaMm2: 198.6, weightKgPerM: 1.56, perimeterCm: 4.99 },
  { id: 'D19', cnsName: 'D19', usName: '#6', diameterMm: 19.05, areaCm2: 2.865, areaMm2: 286.5, weightKgPerM: 2.25, perimeterCm: 5.98 },
  { id: 'D22', cnsName: 'D22', usName: '#7', diameterMm: 22.23, areaCm2: 3.871, areaMm2: 387.1, weightKgPerM: 3.04, perimeterCm: 6.98 },
  { id: 'D25', cnsName: 'D25', usName: '#8', diameterMm: 25.40, areaCm2: 5.067, areaMm2: 506.7, weightKgPerM: 3.98, perimeterCm: 7.98 },
  { id: 'D29', cnsName: 'D29', usName: '#9', diameterMm: 28.65, areaCm2: 6.469, areaMm2: 646.9, weightKgPerM: 5.08, perimeterCm: 9.00 },
  { id: 'D32', cnsName: 'D32', usName: '#10', diameterMm: 32.26, areaCm2: 8.143, areaMm2: 814.3, weightKgPerM: 6.39, perimeterCm: 10.13 },
  { id: 'D36', cnsName: 'D36', usName: '#11', diameterMm: 35.81, areaCm2: 10.07, areaMm2: 1007, weightKgPerM: 7.90, perimeterCm: 11.25 },
  { id: 'D43', cnsName: 'D43', usName: '#14', diameterMm: 43.00, areaCm2: 14.52, areaMm2: 1452, weightKgPerM: 11.4, perimeterCm: 13.51 },
  { id: 'D57', cnsName: 'D57', usName: '#18', diameterMm: 57.33, areaCm2: 25.81, areaMm2: 2581, weightKgPerM: 20.3, perimeterCm: 18.01 },
];

export interface ConcreteGradeSpec {
  id: string;
  label: string;
  psiApprox: string;
  fcKgfCm2: number;
  fcMpa: number;
  ecMpa: number;
  ecKgfCm2: number;
  frMpa: number;
  frKgfCm2: number;
  beta1: number;
  gcMpa: number;
  modularRatioN: number;
  unitWeightKNm3: number;
  usage: string;
}

/**
 * 依台灣《混凝土結構設計規範》(2023) / ACI 318 計算混凝土彈性模數與力學參數
 * Ec (kgf/cm²) = 15,000 × √fc' (kgf/cm²), Ec (MPa) = 4,700 × √fc' (MPa)
 * fr (MPa) = 0.62 × √fc' (MPa), fr (kgf/cm²) = 2.0 × √fc' (kgf/cm²)
 */
export function computeConcreteProperties(
  fcKgfCm2: number,
  options?: { id?: string; label?: string; psiApprox?: string; usage?: string }
): ConcreteGradeSpec {
  const fcMpa = fcKgfCm2 * MPA_PER_KG_CM2;
  const ecMpa = 4700 * Math.sqrt(fcMpa);
  const ecKgfCm2 = 15000 * Math.sqrt(fcKgfCm2);
  const frMpa = 0.62 * Math.sqrt(fcMpa);
  const frKgfCm2 = 2.0 * Math.sqrt(fcKgfCm2);
  // ACI 318 / 台灣規範 §4.2.2.2: beta1 = 0.85 (fc' ≤ 28 MPa), linear to 0.65 (fc' ≥ 55 MPa)
  const beta1 =
    fcMpa <= 28
      ? 0.85
      : Math.max(0.65, 0.85 - (0.05 * (fcMpa - 28)) / 7);
  const gcMpa = ecMpa / (2 * (1 + 0.2)); // ν = 0.2
  const modularRatioN = REBAR_E_MPA / ecMpa;

  return {
    id: options?.id ?? `C-${Math.round(fcKgfCm2)}`,
    label: options?.label ?? `fc' = ${Math.round(fcKgfCm2)} kgf/cm²`,
    psiApprox: options?.psiApprox ?? `${Math.round((fcKgfCm2 * 14.2233) / 100) * 100} psi`,
    fcKgfCm2,
    fcMpa,
    ecMpa,
    ecKgfCm2,
    frMpa,
    frKgfCm2,
    beta1,
    gcMpa,
    modularRatioN,
    unitWeightKNm3: 24.0,
    usage: options?.usage ?? '自訂強度',
  };
}

/** 台灣工程常用各級預拌混凝土強度對照表 (kgf/cm² ⇄ MPa) */
export const CNS_CONCRETE_GRADES: ConcreteGradeSpec[] = [
  computeConcreteProperties(140, {
    id: 'FC-140',
    label: '140 kgf/cm² (C14)',
    psiApprox: '2,000 psi',
    usage: '打底混凝土（PC）、整平墊層',
  }),
  computeConcreteProperties(175, {
    id: 'FC-175',
    label: '175 kgf/cm² (C17.5)',
    psiApprox: '2,500 psi',
    usage: '次要構造物、矮牆、地坪',
  }),
  computeConcreteProperties(210, {
    id: 'FC-210',
    label: '210 kgf/cm² (C21)',
    psiApprox: '3,000 psi',
    usage: '一般低層住宅、擋土牆、水溝箱涵',
  }),
  computeConcreteProperties(245, {
    id: 'FC-245',
    label: '245 kgf/cm² (C24.5)',
    psiApprox: '3,500 psi',
    usage: '標準建築結構、地下室外牆、樓板',
  }),
  computeConcreteProperties(280, {
    id: 'FC-280',
    label: '280 kgf/cm² (C28)',
    psiApprox: '4,000 psi',
    usage: '台灣耐震建築主流（梁、柱、基礎、剪力牆）',
  }),
  computeConcreteProperties(315, {
    id: 'FC-315',
    label: '315 kgf/cm² (C31.5)',
    psiApprox: '4,500 psi',
    usage: '中高層 RC 柱、預力構件、重載地梁',
  }),
  computeConcreteProperties(350, {
    id: 'FC-350',
    label: '350 kgf/cm² (C35)',
    psiApprox: '5,000 psi',
    usage: '高層住宅低樓層柱、橋梁墩柱、剪力牆',
  }),
  computeConcreteProperties(420, {
    id: 'FC-420',
    label: '420 kgf/cm² (C42)',
    psiApprox: '6,000 psi',
    usage: '超高層 RC/SRC 柱、預力箱型梁、核心牆',
  }),
  computeConcreteProperties(490, {
    id: 'FC-490',
    label: '490 kgf/cm² (C49)',
    psiApprox: '7,000 psi',
    usage: '超高層建築核心筒與底層巨柱',
  }),
  computeConcreteProperties(560, {
    id: 'FC-560',
    label: '560 kgf/cm² (C56)',
    psiApprox: '8,000 psi',
    usage: '特殊高強度 SRC／CFT 充填混凝土',
  }),
];

export interface ComputedSteelSectionRow {
  id: string;
  name: string;
  category: SteelSectionCategory;
  props: ComputedSectionProps;
}

/** 所有內建 RH / BH / BOX / PIPE / C / L / WT 斷面之預先計算幾何性質表 */
export const STEEL_SECTION_ROWS: ComputedSteelSectionRow[] = STEEL_SECTIONS.map((item) => ({
  id: item.id,
  name: item.name,
  category: item.category,
  props: computeSectionProperties({
    name: item.name,
    category: item.category,
    dMm: item.dMm,
    bfMm: item.bfMm,
    twMm: item.twMm,
    tfMm: item.tfMm,
    rMm: item.rMm,
  }),
}));

export const STEEL_CATEGORY_LABELS: Record<'ALL' | SteelSectionCategory, string> = {
  ALL: '全部斷面',
  RH: 'RH 熱軋 H 型鋼',
  BH: 'BH 焊接 H 型鋼',
  BOX: 'BOX 箱型柱',
  PIPE: 'PIPE 圓鋼管',
  C: 'C 槽鋼',
  L: 'L 角鋼',
  WT: 'WT T 型鋼',
};

export interface MaterialApplyPayload {
  kind: 'concrete' | 'rebar-grade' | 'steel-grade' | 'steel-section';
  fcMpa?: number;
  fcKgfCm2?: number;
  fyMpa?: number;
  rebarGradeId?: string;
  steelMaterialId?: string;
  steelSectionId?: string;
  label: string;
}
