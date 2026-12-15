import type {
  BuriedPipeInput,
  CompactorLoadMode,
  PipeLiningType,
  SoilCompactionLevel,
} from '../types/pipe';

export interface PipeSizePreset {
  id: string;
  label: string;
  diameterMm: number;
  thicknessMm: number;
  note: string;
}

export interface PipeSteelGrade {
  id: string;
  name: string;
  standard: string;
  yieldStrengthMpa: number;
  elasticModulusMpa: number;
}

export interface PipeLiningOption {
  id: PipeLiningType;
  label: string;
  shortLabel: string;
  allowableDeflectionPct: number;
  description: string;
}

export interface HowardSoilClass {
  id: string;
  name: string;
  uscs: string;
  valuesMpa: Record<SoilCompactionLevel, number>;
  rangesLabel: Record<SoilCompactionLevel, string>;
}

export interface CompactorPreset {
  id: string;
  name: string;
  category: string;
  loadMode: CompactorLoadMode;
  staticKN: number;
  impactFactor: number;
  centrifugalKN: number;
  widthM: number;
  lengthM: number;
  alpha1: number;
  note: string;
}

export interface VehiclePreset {
  id: string;
  name: string;
  standard: string;
  wheelLoadKN: number;
  tireWidthM: number;
  tireLengthM: number;
  wheelSpacingM: number;
  lldf: number;
  note: string;
}

export const PIPE_SIZE_PRESETS: PipeSizePreset[] = [
  { id: 'dn400', label: 'DN400 × 6 mm', diameterMm: 400, thicknessMm: 6, note: 'D/t = 66.7' },
  { id: 'dn600', label: 'DN600 × 8 mm', diameterMm: 600, thicknessMm: 8, note: 'D/t = 75.0' },
  { id: 'dn800', label: 'DN800 × 10 mm', diameterMm: 800, thicknessMm: 10, note: 'D/t = 80.0' },
  { id: 'dn1000', label: 'DN1000 × 10 mm', diameterMm: 1000, thicknessMm: 10, note: 'D/t = 100.0' },
  { id: 'dn1200', label: 'DN1200 × 12 mm（規範範例）', diameterMm: 1200, thicknessMm: 12, note: 'D/t = 100.0' },
  { id: 'dn1500', label: 'DN1500 × 14 mm', diameterMm: 1500, thicknessMm: 14, note: 'D/t = 107.1' },
  { id: 'dn1800', label: 'DN1800 × 14 mm（薄壁 Peaking 檢核）', diameterMm: 1800, thicknessMm: 14, note: 'D/t = 128.6 > 120' },
  { id: 'dn2000', label: 'DN2000 × 16 mm（薄壁大口徑）', diameterMm: 2000, thicknessMm: 16, note: 'D/t = 125.0 > 120' },
];

export const PIPE_STEEL_GRADES: PipeSteelGrade[] = [
  // CNS / JIS 常用鋼管鋼材
  { id: 'ss400', name: 'SS400 / STK400', standard: 'CNS / JIS', yieldStrengthMpa: 245, elasticModulusMpa: 206000 },
  { id: 'sm400', name: 'SM400A / B', standard: 'CNS / JIS', yieldStrengthMpa: 245, elasticModulusMpa: 206000 },
  { id: 'sm490', name: 'SM490A / B', standard: 'CNS / JIS', yieldStrengthMpa: 325, elasticModulusMpa: 206000 },

  // API 5L (46th Ed.) / ISO 3183 全系列管線鋼管規格 (PSL1 / PSL2)
  { id: 'api5l_a25', name: 'API 5L Gr.A25 (L175) [PSL1]', standard: 'API 5L', yieldStrengthMpa: 175, elasticModulusMpa: 206000 },
  { id: 'api5l_a', name: 'API 5L Gr.A (L210) [PSL1]', standard: 'API 5L', yieldStrengthMpa: 210, elasticModulusMpa: 206000 },
  { id: 'api5l_b', name: 'API 5L Gr.B (L245) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 245, elasticModulusMpa: 206000 },
  { id: 'api5l_x42', name: 'API 5L X42 (L290) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 290, elasticModulusMpa: 206000 },
  { id: 'api5l_x46', name: 'API 5L X46 (L320) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 320, elasticModulusMpa: 206000 },
  { id: 'api5l_x52', name: 'API 5L X52 (L360) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 360, elasticModulusMpa: 206000 },
  { id: 'api5l_x56', name: 'API 5L X56 (L390) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 390, elasticModulusMpa: 206000 },
  { id: 'api5l_x60', name: 'API 5L X60 (L415) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 415, elasticModulusMpa: 206000 },
  { id: 'api5l_x65', name: 'API 5L X65 (L450) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 450, elasticModulusMpa: 206000 },
  { id: 'api5l_x70', name: 'API 5L X70 (L485) [PSL1/2]', standard: 'API 5L', yieldStrengthMpa: 485, elasticModulusMpa: 206000 },
  { id: 'api5l_x80', name: 'API 5L X80 (L555) [PSL2]', standard: 'API 5L', yieldStrengthMpa: 555, elasticModulusMpa: 206000 },
  { id: 'api5l_x90', name: 'API 5L X90 (L625) [PSL2]', standard: 'API 5L', yieldStrengthMpa: 625, elasticModulusMpa: 206000 },
  { id: 'api5l_x100', name: 'API 5L X100 (L690) [PSL2]', standard: 'API 5L', yieldStrengthMpa: 690, elasticModulusMpa: 206000 },
  { id: 'api5l_x120', name: 'API 5L X120 (L830) [PSL2]', standard: 'API 5L', yieldStrengthMpa: 830, elasticModulusMpa: 206000 },
];

export const PIPE_LINING_OPTIONS: PipeLiningOption[] = [
  {
    id: 'flexible',
    label: '裸管或柔性塗層（環氧樹脂、PE 等）',
    shortLabel: '柔性塗層 ≤ 5%',
    allowableDeflectionPct: 5.0,
    description: 'AWWA M11 允許長期徑向變形率上限 5%',
  },
  {
    id: 'mortar_coated',
    label: '水泥砂漿外包＋柔性內襯',
    shortLabel: '砂漿外包 ≤ 3%',
    allowableDeflectionPct: 3.0,
    description: '防止外包水泥砂漿開裂，允許變形率上限 3%',
  },
  {
    id: 'mortar_lined',
    label: '水泥砂漿內襯（剛性襯裡）',
    shortLabel: '剛性內襯 ≤ 2%',
    allowableDeflectionPct: 2.0,
    description: '防止剛性水泥砂漿內襯龜裂剝落，允許變形率上限 2%',
  },
  {
    id: 'custom',
    label: '自訂允許變形率上限',
    shortLabel: '自訂限值',
    allowableDeflectionPct: 3.0,
    description: '依專案業主或管材製造商指定之特殊變形控制基準',
  },
];

export const SOIL_COMPACTION_LABELS: {
  id: SoilCompactionLevel;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'dumped', label: '傾倒未夯實', shortLabel: '未夯實' },
  { id: 'slight', label: '輕度夯實 (<85%)', shortLabel: '<85%' },
  { id: 'moderate', label: '中度夯實 (85%~95%)', shortLabel: '85~95%' },
  { id: 'high', label: '高度夯實 (>95%)', shortLabel: '>95%' },
];

/**
 * AWWA M11 / Howard 管側回填土反力模數 E' 參考表 (MPa)
 * 嚴格對應規範附表數值（代入公式時乘 1000 換算為 kPa）
 */
export const HOWARD_SOIL_TABLE: HowardSoilClass[] = [
  {
    id: 'fine_grain',
    name: '細粒土（黏土／粉土）',
    uscs: 'CL, ML',
    valuesMpa: { dumped: 0.35, slight: 1.4, moderate: 2.8, high: 6.9 },
    rangesLabel: { dumped: '0.3 ~ 0.7', slight: '1.4', moderate: '2.8', high: '6.9' },
  },
  {
    id: 'coarse_with_fines',
    name: '含細料之砂／礫石',
    uscs: 'SM, SC, GM, GC',
    valuesMpa: { dumped: 1.0, slight: 2.8, moderate: 6.9, high: 13.8 },
    rangesLabel: { dumped: '0.7 ~ 1.4', slight: '2.8', moderate: '6.9', high: '13.8' },
  },
  {
    id: 'clean_sand_gravel',
    name: '乾淨砂／級配礫石',
    uscs: 'SW, SP, GW, GP',
    valuesMpa: { dumped: 1.4, slight: 6.9, moderate: 13.8, high: 20.7 },
    rangesLabel: { dumped: '1.4', slight: '6.9', moderate: '13.8', high: '20.7' },
  },
  {
    id: 'crushed_rock',
    name: '碎石（Crushed Rock）',
    uscs: 'Crushed Rock',
    valuesMpa: { dumped: 6.9, slight: 20.7, moderate: 20.7, high: 20.7 },
    rangesLabel: { dumped: '6.9', slight: '20.7', moderate: '20.7', high: '20.7' },
  },
];

export const COMPACTOR_PRESETS: CompactorPreset[] = [
  {
    id: 'plate_tamper',
    name: '小型震動夯實機／蛙夯（1.5 kN × 2.0）',
    category: '管頂初層保護夯實',
    loadMode: 'vibratory',
    staticKN: 1.5,
    impactFactor: 2.0,
    centrifugalKN: 12,
    widthM: 0.45,
    lengthM: 0.35,
    alpha1: 1.0,
    note: '適用於管頂 30 cm 內薄層回填，低接觸應力',
  },
  {
    id: 'light_vib_roller',
    name: '小型雙輪振動壓路機（30 kN × 1.5）',
    category: '管溝中層壓實',
    loadMode: 'vibratory',
    staticKN: 30,
    impactFactor: 1.5,
    centrifugalKN: 25,
    widthM: 1.2,
    lengthM: 0.25,
    alpha1: 1.15,
    note: '常用於都市道路管溝回填壓實',
  },
  {
    id: 'medium_vib_roller',
    name: '中型振動壓路機（60 kN × 1.5，範例基準）',
    category: '標準道路級配夯實',
    loadMode: 'vibratory',
    staticKN: 60,
    impactFactor: 1.5,
    centrifugalKN: 30,
    widthM: 2.0,
    lengthM: 0.3,
    alpha1: 1.15,
    note: '鋼輪靜重 60 kN、If = 1.5 → F1 = 90 kN（對應規範第五章示範）',
  },
  {
    id: 'heavy_vib_roller',
    name: '大型單鋼輪振動壓路機（100 kN × 1.8）',
    category: '重型路基滾壓',
    loadMode: 'vibratory',
    staticKN: 100,
    impactFactor: 1.8,
    centrifugalKN: 120,
    widthM: 2.13,
    lengthM: 0.35,
    alpha1: 1.15,
    note: '高能壓實機具，須特別檢核最小安全覆土厚度 Hmin',
  },
  {
    id: 'static_roller',
    name: '靜壓式鐵輪壓路機（80 kN，不開振動）',
    category: '靜壓保護施工',
    loadMode: 'static',
    staticKN: 80,
    impactFactor: 1.0,
    centrifugalKN: 0,
    widthM: 1.8,
    lengthM: 0.3,
    alpha1: 1.15,
    note: '淺覆土區關閉振動改採靜壓模式降低動力衝擊',
  },
];

export const VEHICLE_PRESETS: VehiclePreset[] = [
  {
    id: 'hs20_hl93',
    name: 'AASHTO HS20-44 / HL-93 標準重軸（145 kN）',
    standard: 'AASHTO LRFD',
    wheelLoadKN: 72.5,
    tireWidthM: 0.51,
    tireLengthM: 0.25,
    wheelSpacingM: 1.8,
    lldf: 1.15,
    note: '單側雙輪組重 Pw = 72.5 kN，b0 = 0.51 m, l0 = 0.25 m, Sw = 1.80 m',
  },
  {
    id: 'hs25_heavy',
    name: 'HS25 加重設計車輛（181.25 kN 軸重）',
    standard: '1.25 × HS20',
    wheelLoadKN: 90.625,
    tireWidthM: 0.51,
    tireLengthM: 0.25,
    wheelSpacingM: 1.8,
    lldf: 1.15,
    note: '港區、重工業區或高載重幹道加嚴檢核',
  },
  {
    id: 'dump_truck_35t',
    name: '重型砂石車／施工傾卸車（160 kN 單軸）',
    standard: '工地重車檢核',
    wheelLoadKN: 80,
    tireWidthM: 0.55,
    tireLengthM: 0.28,
    wheelSpacingM: 1.85,
    lldf: 1.0,
    note: '尚未鋪設剛性面層前之工區重型卡車通行檢核',
  },
  {
    id: 'super_trailer',
    name: '特重低床拖板車／吊車單軸（200 kN）',
    standard: '特殊超重車',
    wheelLoadKN: 100,
    tireWidthM: 0.6,
    tireLengthM: 0.3,
    wheelSpacingM: 1.9,
    lldf: 1.15,
    note: '大型變壓器、預鑄梁或吊車通行檢核',
  },
];

/**
 * 預設參數嚴格對應規範第五章完整數值示範：
 * D = 1200 mm, t = 12 mm, SS400 (245 MPa), E = 206,000 MPa, 柔性內襯 (5%)
 * γ = 19 kN/m³, E' = 14 MPa (14,000 kPa), K = 0.10, hw = 0
 * 工況一：H1 = 0.50 m, 中型振動壓路機 60 kN × 1.5 = 90 kN, 2.0×0.3 m, α1 = 1.15, DL1 = 1.0
 * 工況二：H2 = 1.50 m, HS20-44 Pw = 72.5 kN, 0.51×0.25 m, Sw = 1.80 m, LLDF = 1.15, DL2 = 1.25
 */
export function createDefaultPipeInput(): BuriedPipeInput {
  return {
    projectName: '明挖埋地鋼管雙工況變形檢核（DN1200 範例）',
    diameterMm: 1200,
    thicknessMm: 12,
    steelGradeId: 'ss400',
    elasticModulusMpa: 206000,
    yieldStrengthMpa: 245,
    liningType: 'flexible',
    customAllowableDeflectionPct: 3.0,

    soilUnitWeightKNm3: 19,
    soilReactionModulusMpa: 14,
    beddingConstantK: 0.1,
    groundwaterHeightM: 0,
    fsYield: 2.0,
    fsBuckling: 2.5,

    coverDepth1M: 0.5,
    compactorPresetId: 'medium_vib_roller',
    compactorLoadMode: 'vibratory',
    compactorStaticKN: 60,
    compactorImpactFactor: 1.5,
    compactorCentrifugalKN: 30,
    compactorWidthM: 2.0,
    compactorLengthM: 0.3,
    stressSpreadAlpha1: 1.15,
    deflectionLag1: 1.0,

    coverDepth2M: 1.5,
    vehiclePresetId: 'hs20_hl93',
    wheelLoadKN: 72.5,
    tireWidthM: 0.51,
    tireLengthM: 0.25,
    wheelSpacingM: 1.8,
    lldf: 1.15,
    deflectionLag2: 1.25,
  };
}
