import taiwanDataRaw from '../data/taiwanSeismicData.json';
import faultDataRaw from '../data/faultDatabase.json';
import type {
  BuildingClass,
  FaultSpectrumDetail,
  PeriodMethod,
  PeriodSource,
  SoilLayerInput,
  SoilLayerResult,
  SpectrumInput,
  SpectrumResult,
  StoryForceRow,
  StructuralSystemOption,
  VerticalDistributionResult,
  VerticalForceResult,
  Vs30Result,
} from '../types/spectrum';

type ZoneTuple = [number, number, number, number];
type TaipeiTuple = ['Taipei', 1 | 2 | 3];
type DistrictValue = ZoneTuple | TaipeiTuple | Record<string, ZoneTuple | TaipeiTuple>;
export type TaiwanSeismicDatabase = Record<string, Record<string, DistrictValue>>;

interface FaultCoeffSet {
  SSD: Record<string, number>;
  S1D: Record<string, number>;
  SSM: Record<string, number>;
  S1M: Record<string, number>;
  districts?: string[];
}

interface FaultEntry {
  SSD?: Record<string, number>;
  S1D?: Record<string, number>;
  SSM?: Record<string, number>;
  S1M?: Record<string, number>;
  districts?: string[];
  coefficients?: Record<string, FaultCoeffSet>;
}

export const TAIWAN_SEISMIC_DATA = taiwanDataRaw as unknown as TaiwanSeismicDatabase;
export const FAULT_DATABASE = faultDataRaw as unknown as Record<string, FaultEntry>;

export const SOIL_TYPES: Record<1 | 2 | 3, string> = {
  1: '第一類地盤 (堅實)',
  2: '第二類地盤 (普通)',
  3: '第三類地盤 (軟弱)',
};

export const BUILDING_CLASSES: Array<{ value: BuildingClass; factor: number; desc: string }> = [
  { value: '第一類', factor: 1.5, desc: '防災、救災、醫院、消防等重要建築物 (I = 1.5)' },
  { value: '第二類', factor: 1.5, desc: '儲存大量毒性或爆炸性危險物品建築物 (I = 1.5)' },
  { value: '第三類', factor: 1.25, desc: '學校、戲院、車站等公眾聚集建築物 (I = 1.25)' },
  { value: '第四類', factor: 1.0, desc: '一般住宅、辦公、商業等建築物 (I = 1.0)' },
];

export const PERIOD_METHOD_LABELS: Record<PeriodMethod, string> = {
  steel: '鋼構造（T = 0.085 hn^0.75，公式 2-7）',
  concrete: 'RC / SRC 構造（T = 0.070 hn^0.75，公式 2-8）',
  other: '其他構造（T = 0.050 hn^0.75，公式 2-9）',
};

/** 規範表 1-3 完整結構系統資料庫 */
export const STRUCTURAL_SYSTEMS: StructuralSystemOption[] = [
  // 一、承重牆系統
  { id: 'bw_1_1', category: '一、承重牆系統', label: '1.輕構架牆-(1)具剪力嵌版', R: 3.2, heightLimit: 12 },
  { id: 'bw_1_2', category: '一、承重牆系統', label: '1.輕構架牆-(2)具剪角斜撐', R: 2.4, heightLimit: 20 },
  { id: 'bw_2', category: '一、承重牆系統', label: '2.鋼筋混凝土牆配置鋼筋混凝土邊界構架', R: 3.2, heightLimit: 50 },

  // 二、構架系統
  { id: 'fr_1_1', category: '二、構架系統', label: '1.輕構架牆-(1)具剪力嵌版（構架系統）', R: 3.2, heightLimit: 12 },
  { id: 'fr_1_2', category: '二、構架系統', label: '1.輕構架牆-(2)具對角斜撐', R: 2.4, heightLimit: 20 },
  { id: 'fr_2_1', category: '二、構架系統', label: '2.剪力牆-(1)鋼筋混凝土牆配置鋼筋混凝土邊界構架', R: 3.6, heightLimit: 50 },
  { id: 'fr_2_2', category: '二、構架系統', label: '2.剪力牆-(2)鋼筋混凝土牆配置鋼骨鋼筋混凝土邊界構架', R: 3.6, heightLimit: 50 },
  { id: 'fr_2_3', category: '二、構架系統', label: '2.剪力牆-(3)鋼板牆配置鋼造或鋼骨鋼筋混凝土邊界構架', R: 4.2, heightLimit: 50 },
  { id: 'fr_2_4', category: '二、構架系統', label: '2.剪力牆-(4)鋼板鋼筋混凝土牆配置鋼骨鋼筋混凝土邊界構架', R: 4.0, heightLimit: 50 },
  { id: 'fr_3_1', category: '二、構架系統', label: '3.斜撐-(1)鋼造偏心斜撐配置鋼造邊界構架', R: 4.2, heightLimit: 50 },
  { id: 'fr_3_2', category: '二、構架系統', label: '3.斜撐-(2)鋼造同心斜撐配置鋼造邊界構架', R: 2.0, heightLimit: 12 },
  { id: 'fr_3_3', category: '二、構架系統', label: '3.斜撐-(3)鋼造或SRC造偏心斜撐及鋼梁配置SRC邊界構材', R: 4.2, heightLimit: 50 },
  { id: 'fr_3_4', category: '二、構架系統', label: '3.斜撐-(4)鋼造特殊同心斜撐配置SRC邊界構材', R: 3.0, heightLimit: 50 },
  { id: 'fr_3_5', category: '二、構架系統', label: '3.斜撐-(5)鋼造特殊同心斜撐配置鋼造邊界構材', R: 3.6, heightLimit: 50 },
  { id: 'fr_3_6', category: '二、構架系統', label: '3.斜撐-(6)挫屈束制支撐配置鋼造邊界構材', R: 4.8, heightLimit: 50 },

  // 三、抗彎矩構架系統
  { id: 'mf_1_1', category: '三、抗彎矩構架系統', label: '1.特殊抗彎矩構架-(1)鋼造', R: 4.8, heightLimit: null },
  { id: 'mf_1_2', category: '三、抗彎矩構架系統', label: '1.特殊抗彎矩構架-(2)鋼筋混凝土造', R: 4.8, heightLimit: null },
  { id: 'mf_1_3', category: '三、抗彎矩構架系統', label: '1.特殊抗彎矩構架-(3)鋼骨鋼筋混凝土造', R: 4.8, heightLimit: null },
  { id: 'mf_2_1', category: '三、抗彎矩構架系統', label: '2.部分勁度抗彎矩構架-(1)鋼造', R: 3.2, heightLimit: 12 },
  { id: 'mf_2_2', category: '三、抗彎矩構架系統', label: '2.部分勁度抗彎矩構架-(2)鋼筋混凝土造', R: 2.8, heightLimit: 12 },
  { id: 'mf_3', category: '三、抗彎矩構架系統', label: '3.特殊桁架抗彎矩構架', R: 4.0, heightLimit: 50 },

  // 四、二元系統
  { id: 'du_1_1', category: '四、二元系統', label: '1.剪力牆-(1)鋼筋混凝土牆配置鋼筋混凝土邊界構材', R: 4.8, heightLimit: null },
  { id: 'du_1_2', category: '四、二元系統', label: '1.剪力牆-(2)鋼筋混凝土牆配置鋼骨鋼筋混凝土邊界構材', R: 4.8, heightLimit: null },
  { id: 'du_1_3', category: '四、二元系統', label: '1.剪力牆-(3)鋼板牆配置鋼造或鋼骨鋼筋混凝土邊界構材', R: 4.8, heightLimit: null },
  { id: 'du_1_4', category: '四、二元系統', label: '1.剪力牆-(4)鋼板鋼筋混凝土牆配置鋼骨鋼筋混凝土邊界構材', R: 4.8, heightLimit: null },
  { id: 'du_2_1', category: '四、二元系統', label: '2.斜撐-(1)鋼造偏心斜撐配置鋼造邊界構材', R: 4.8, heightLimit: null },
  { id: 'du_2_2', category: '四、二元系統', label: '2.斜撐-(2)鋼造特殊同心斜撐配置鋼造邊界構材', R: 4.2, heightLimit: null },
  { id: 'du_2_3', category: '四、二元系統', label: '2.斜撐-(3)鋼造或SRC造偏心斜撐及鋼梁配置SRC邊界構材', R: 4.8, heightLimit: null },
  { id: 'du_2_4', category: '四、二元系統', label: '2.斜撐-(4)鋼造特殊同心斜撐配置SRC邊界構材', R: 4.2, heightLimit: null },
  { id: 'du_2_5', category: '四、二元系統', label: '2.斜撐-(5)挫屈束制支撐配置鋼造邊界構材', R: 4.8, heightLimit: null },

  // 自訂
  { id: 'custom', category: '自訂系統', label: '自行輸入 R 值', R: 0, heightLimit: null },
];

export const DEFAULT_SPECTRUM_INPUT: SpectrumInput = {
  city: '臺中市',
  district: '西屯區',
  village: '',
  soilType: 2,
  customSsD: 0.7,
  customS1D: 0.4,
  customSsM: 0.9,
  customS1M: 0.5,
  buildingHeight: 30,
  storyCount: 10,
  customStories: [],
  periodMethod: 'concrete',
  customPeriod: '',
  buildingClass: '第四類',
  alphaY: 1.0,
  structuralSystemId: 'mf_1_2',
  customR: 4.8,
  weight: 1000,
  dampingRatio: 5.0,
  nearFaultEnabled: false,
  faultSelections: [],
  basementDepth: 10,
  basementWeight: 500,
  spectrumDisplay: 'all',
  showBaseSpectrum: true,
  showIndividualFaults: true,
  showEnvelope: true,
};

export const DEFAULT_SOIL_LAYERS: SoilLayerInput[] = [
  { id: 'layer-1', type: 'cohesive_qu', thickness: '6', value: '0.8' },
  { id: 'layer-2', type: 'sandy', thickness: '14', value: '18' },
  { id: 'layer-3', type: 'cohesive', thickness: '10', value: '15' },
];

export function linearInterpolate(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (xs[i] <= x && x <= xs[i + 1]) {
      const ratio = (x - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] + ratio * (ys[i + 1] - ys[i]);
    }
  }
  return ys[ys.length - 1];
}

export function getCities(): string[] {
  return Object.keys(TAIWAN_SEISMIC_DATA);
}

export function getDistricts(city: string): string[] {
  const cityObj = TAIWAN_SEISMIC_DATA[city];
  return cityObj ? Object.keys(cityObj) : [];
}

export function getVillages(city: string, district: string): string[] {
  const distData = TAIWAN_SEISMIC_DATA[city]?.[district];
  if (!distData || Array.isArray(distData)) return [];
  return Object.keys(distData);
}

export function lookupLocationData(
  city: string,
  district: string,
  village: string
): ZoneTuple | TaipeiTuple | null {
  const distData = TAIWAN_SEISMIC_DATA[city]?.[district];
  if (!distData) return null;
  if (Array.isArray(distData)) return distData;
  if (village && distData[village]) return distData[village];
  const firstKey = Object.keys(distData)[0];
  return firstKey ? distData[firstKey] : null;
}

/** 短週期工址放大係數 Fa（規範表 2-4(a)） */
export function getFa(ss: number, soilType: 1 | 2 | 3): { value: number; clamped: boolean } {
  if (soilType === 1) return { value: 1.0, clamped: ss < 0.5 };
  const clamped = ss < 0.5;
  const effectiveSs = Math.max(ss, 0.5);
  const ssPoints = [0.5, 0.6, 0.7, 0.8, 0.9];
  const valsType2 = [1.1, 1.1, 1.0, 1.0, 1.0];
  const valsType3 = [1.2, 1.2, 1.1, 1.0, 1.0];
  const target = soilType === 2 ? valsType2 : valsType3;
  return { value: linearInterpolate(effectiveSs, ssPoints, target), clamped };
}

/** 一秒週期工址放大係數 Fv（規範表 2-4(b)） */
export function getFv(s1: number, soilType: 1 | 2 | 3): { value: number; clamped: boolean } {
  if (soilType === 1) return { value: 1.0, clamped: s1 < 0.3 };
  const clamped = s1 < 0.3;
  const effectiveS1 = Math.max(s1, 0.3);
  const s1Points = [0.3, 0.35, 0.4, 0.45, 0.5];
  const valsType2 = [1.5, 1.4, 1.3, 1.2, 1.1];
  const valsType3 = [1.8, 1.7, 1.6, 1.5, 1.4];
  const target = soilType === 2 ? valsType2 : valsType3;
  return { value: linearInterpolate(effectiveS1, s1Points, target), clamped };
}

/** 短週期阻尼修正係數 Bs（規範表 3-1） */
export function getBs(dampingRatio: number): number {
  const points = [2, 5, 10, 20, 30, 40, 50];
  const vals = [0.8, 1.0, 1.33, 1.6, 1.79, 1.87, 1.93];
  if (dampingRatio < 2) return 0.8;
  if (dampingRatio > 50) return 1.93;
  return linearInterpolate(dampingRatio, points, vals);
}

/** 一秒週期阻尼修正係數 B1（規範表 3-1） */
export function getB1(dampingRatio: number): number {
  const points = [2, 5, 10, 20, 30, 40, 50];
  const vals = [0.8, 1.0, 1.25, 1.5, 1.63, 1.7, 1.75];
  if (dampingRatio < 2) return 0.8;
  if (dampingRatio > 50) return 1.75;
  return linearInterpolate(dampingRatio, points, vals);
}

export function getImportanceFactor(buildingClass: BuildingClass): number {
  const found = BUILDING_CLASSES.find((b) => b.value === buildingClass);
  return found ? found.factor : 1.0;
}

export function getRaFactor(
  systemId: string,
  isTaipei: boolean,
  customR: number
): { R: number; Ra: number; heightLimit: number | null; label: string } {
  const sys = STRUCTURAL_SYSTEMS.find((s) => s.id === systemId) ?? STRUCTURAL_SYSTEMS[16];
  const R = sys.id === 'custom' ? Math.max(1.0, Math.min(10.0, customR || 3.2)) : sys.R;
  const Ra = isTaipei ? 1 + (R - 1) / 2.0 : 1 + (R - 1) / 1.5;
  return {
    R,
    Ra,
    heightLimit: sys.id === 'custom' ? null : sys.heightLimit,
    label: sys.label,
  };
}

export function calculateEmpiricalPeriod(height: number, method: PeriodMethod): number {
  const h = Math.max(1, height);
  const coeff = method === 'steel' ? 0.085 : method === 'concrete' ? 0.07 : 0.05;
  return Math.round(coeff * Math.pow(h, 0.75) * 1000) / 1000;
}

/** 結構系統地震力折減係數 Fu（公式 2-12） */
export function calculateFu(T: number, T0: number, rCapacity: number): number {
  if (T0 <= 0) return rCapacity;
  const sqrtTerm = Math.sqrt(Math.max(1, 2 * rCapacity - 1));
  if (T >= T0) return rCapacity;
  if (T >= 0.6 * T0) {
    return sqrtTerm + ((rCapacity - sqrtTerm) * (T - 0.6 * T0)) / (0.4 * T0);
  }
  if (T >= 0.2 * T0) return sqrtTerm;
  return 1 + ((sqrtTerm - 1) * T) / (0.2 * T0);
}

/** 計算含阻尼修正之設計 / 最大考量譜加速度（表 3-2 一般工址、表 3-3 台北盆地） */
export function calculateSaWithDamping(
  t: number,
  sShort: number,
  s1: number,
  t0Original: number,
  bs: number,
  b1: number,
  isTaipei: boolean
): number {
  const t0 = isTaipei
    ? (t0Original * bs) / b1
    : sShort * b1 > 0
      ? (s1 * bs) / (sShort * b1)
      : t0Original;

  const ts = 0.2 * t0;
  const tl = 2.5 * t0;

  if (ts <= 0) return 0;

  if (t <= ts) {
    return (sShort / bs) * (0.4 + (0.6 * t) / ts);
  }
  if (t <= t0) {
    return sShort / bs;
  }
  if (t <= tl) {
    return isTaipei ? (t0Original * sShort) / (b1 * t) : s1 / (b1 * t);
  }
  return (0.4 * sShort) / bs;
}

/** 查詢指定縣市行政區的鄰近活動斷層清單 */
export function getAvailableFaultsForDistrict(city: string, district: string): string[] {
  if (!city || !district || city === '台北盆地' || city === '臺北盆地' || city === '自訂') return [];
  const normalizedCity = city.replace(/^台/, '臺');
  const location = `${normalizedCity}-${district}`;
  const allCounty = `${normalizedCity}-全縣`;
  const allCity = `${normalizedCity}-全市`;
  const results: string[] = [];

  for (const [faultName, data] of Object.entries(FAULT_DATABASE)) {
    if (data.districts) {
      if (
        data.districts.includes(location) ||
        data.districts.includes(allCounty) ||
        data.districts.includes(allCity)
      ) {
        results.push(faultName);
        continue;
      }
    }
    if (data.coefficients) {
      const matched = Object.values(data.coefficients).some(
        (group) =>
          group.districts?.includes(location) ||
          group.districts?.includes(allCounty) ||
          group.districts?.includes(allCity)
      );
      if (matched) results.push(faultName);
    }
  }
  return results;
}

/** 線性內插斷層距離對應之震區譜加速度係數（支援區域差異） */
export function interpolateFaultCoefficient(
  distanceKm: number,
  faultName: string,
  coefType: 'SSD' | 'S1D' | 'SSM' | 'S1M',
  location?: string
): number | null {
  const faultData = FAULT_DATABASE[faultName];
  if (!faultData) return null;

  const normalizedLocation = location ? location.replace(/^台/, '臺') : undefined;
  const cityPrefix = normalizedLocation ? normalizedLocation.split('-')[0] : '';
  const allCounty = cityPrefix ? `${cityPrefix}-全縣` : '';
  const allCity = cityPrefix ? `${cityPrefix}-全市` : '';

  let coefMap: Record<string, number> | undefined;
  if (faultData.coefficients) {
    for (const group of Object.values(faultData.coefficients)) {
      if (
        normalizedLocation &&
        group.districts &&
        (group.districts.includes(normalizedLocation) ||
          (allCounty && group.districts.includes(allCounty)) ||
          (allCity && group.districts.includes(allCity)))
      ) {
        coefMap = group[coefType];
        break;
      }
    }
    if (!coefMap) {
      coefMap = faultData.coefficients.default?.[coefType];
    }
  } else {
    coefMap = faultData[coefType];
  }

  if (!coefMap) return null;
  const distances = Object.keys(coefMap)
    .map(Number)
    .sort((a, b) => a - b);
  const values = distances.map((d) => coefMap![String(d)]);
  return linearInterpolate(distanceKm, distances, values);
}

/** 規範公式 (2-2)：修正 (Sa/Fu)m 折減後譜加速度比值 */
export function modifyRatio(ratio: number): number {
  if (ratio <= 0.3) return ratio;
  if (ratio < 0.8) return 0.52 * ratio + 0.144;
  return 0.7 * ratio;
}

function generatePeriodGrid(tMax: number, keyPeriods: number[]): number[] {
  const points = new Set<number>();
  const count = 340;
  for (let i = 0; i <= count; i++) {
    points.add(Number(((i / count) * tMax).toFixed(5)));
  }
  for (const kp of keyPeriods) {
    if (Number.isFinite(kp) && kp >= 0 && kp <= tMax) {
      points.add(Number(kp.toFixed(5)));
    }
  }
  return Array.from(points).sort((a, b) => a - b);
}

/**
 * 規範 2.18 節解說：柱垂直地震力單位長度係數計算
 * - 一般區域與臺北盆地工址：0.40 * SDS * I / (2 * αy)
 * - 近斷層工址：0.80 * SDS * I / (3 * αy)
 */
export function calculateColumnVerticalForce(params: {
  isTaipei: boolean;
  isNearFaultZone: boolean;
  nearFaultActive: boolean;
  city: string;
  district: string;
  Sds: number;
  importanceFactor: number;
  alphaY: number;
}): VerticalForceResult {
  const { isTaipei, isNearFaultZone, nearFaultActive, city, district, Sds, importanceFactor, alphaY } =
    params;

  const siteCategory: 'taipei' | 'near_fault' | 'general' = isTaipei
    ? 'taipei'
    : isNearFaultZone
      ? 'near_fault'
      : 'general';

  if (siteCategory === 'near_fault') {
    const columnUnitLengthCoeff =
      alphaY > 0 ? (0.8 * Sds * importanceFactor) / (3 * alphaY) : 0;
    return {
      siteCategory: 'near_fault',
      siteCategoryLabel: '近斷層工址',
      isNearFaultZone: true,
      ratio: 2 / 3,
      ratioLabel: '2/3',
      regionNote: nearFaultActive
        ? '近斷層工址（規範 2.18 節解說，已採近斷層包絡 SDS，係數 0.80 SDS I / 3αy）'
        : `近斷層工址（${city}${district}屬規範表列鄰近斷層區域，係數 0.80 SDS I / 3αy；可於左側 04 設定斷層距離更新包絡 SDS）`,
      formulaText: '0.80 × SDS × I / (3 × αy)',
      substitutionText: `0.80 × ${Sds.toFixed(3)} × ${importanceFactor.toFixed(2)} / (3 × ${alphaY.toFixed(2)})`,
      columnUnitLengthCoeff,
    };
  }

  const columnUnitLengthCoeff =
    alphaY > 0 ? (0.4 * Sds * importanceFactor) / (2 * alphaY) : 0;

  if (siteCategory === 'taipei') {
    return {
      siteCategory: 'taipei',
      siteCategoryLabel: '臺北盆地工址',
      isNearFaultZone: false,
      ratio: 0.5,
      ratioLabel: '1/2',
      regionNote: '臺北盆地工址（規範 2.18 節解說，柱垂直地震力係數 0.40 SDS I / 2αy）',
      formulaText: '0.40 × SDS × I / (2 × αy)',
      substitutionText: `0.40 × ${Sds.toFixed(3)} × ${importanceFactor.toFixed(2)} / (2 × ${alphaY.toFixed(2)})`,
      columnUnitLengthCoeff,
    };
  }

  return {
    siteCategory: 'general',
    siteCategoryLabel: '一般工址',
    isNearFaultZone: false,
    ratio: 0.5,
    ratioLabel: '1/2',
    regionNote: '一般區域工址（規範 2.18 節解說，柱垂直地震力係數 0.40 SDS I / 2αy）',
    formulaText: '0.40 × SDS × I / (2 × αy)',
    substitutionText: `0.40 × ${Sds.toFixed(3)} × ${importanceFactor.toFixed(2)} / (2 × ${alphaY.toFixed(2)})`,
    columnUnitLengthCoeff,
  };
}

export function calculateSpectrum(input: SpectrumInput): SpectrumResult {
  const isTaipei = input.city === '台北盆地' || input.city === '臺北盆地';
  const isCustom = input.city === '自訂';
  const locData = lookupLocationData(input.city, input.district, input.village);

  let taipeiSubzone: 1 | 2 | 3 | null = null;
  let taipeiZoneLabel: string | null = null;
  let baseSsD = Math.max(0.05, input.customSsD || 0.7);
  let baseS1D = Math.max(0.05, input.customS1D || 0.4);
  let baseSsM = Math.max(0.05, input.customSsM || 0.9);
  let baseS1M = Math.max(0.05, input.customS1M || 0.5);

  if (isTaipei) {
    taipeiSubzone = locData && locData[0] === 'Taipei' ? (locData[1] as 1 | 2 | 3) : 1;
    taipeiZoneLabel = `台北${taipeiSubzone === 1 ? '一' : taipeiSubzone === 2 ? '二' : '三'}區`;
    const t0Tp = taipeiSubzone === 1 ? 1.6 : taipeiSubzone === 2 ? 1.3 : 1.05;
    baseSsD = 0.6;
    baseS1D = Number((0.6 * t0Tp).toFixed(3));
    baseSsM = 0.8;
    baseS1M = Number((0.8 * t0Tp).toFixed(3));
  } else if (!isCustom && locData && typeof locData[0] === 'number') {
    const tuple = locData as ZoneTuple;
    baseSsD = tuple[0];
    baseS1D = tuple[1];
    baseSsM = tuple[2];
    baseS1M = tuple[3];
  }

  const locationLabel = isCustom
    ? '自訂震區參數'
    : [input.city, input.district, input.village].filter(Boolean).join(' · ');

  const dampingRatio = Math.max(0.5, Math.min(60, input.dampingRatio || 5.0));
  const bs = getBs(dampingRatio);
  const b1 = getB1(dampingRatio);

  let ssD = baseSsD;
  let s1D = baseS1D;
  let ssM = baseSsM;
  let s1M = baseS1M;

  const activeFaultInputs =
    !isTaipei && !isCustom && input.nearFaultEnabled
      ? input.faultSelections.filter((f) => f.enabled && Number.isFinite(f.distanceKm) && f.distanceKm >= 0)
      : [];

  const nearFaultActive = activeFaultInputs.length > 0;
  const faultLocationKey = `${input.city}-${input.district}`;
  const clampedWarnings: string[] = [];

  const preliminaryFaultDetails: Array<Omit<FaultSpectrumDetail, 'saDValues' | 'saMValues'>> = [];

  if (nearFaultActive) {
    for (const f of activeFaultInputs) {
      const fSSD =
        interpolateFaultCoefficient(f.distanceKm, f.faultName, 'SSD', faultLocationKey) ?? baseSsD;
      const fS1D =
        interpolateFaultCoefficient(f.distanceKm, f.faultName, 'S1D', faultLocationKey) ?? baseS1D;
      const fSSM =
        interpolateFaultCoefficient(f.distanceKm, f.faultName, 'SSM', faultLocationKey) ?? baseSsM;
      const fS1M =
        interpolateFaultCoefficient(f.distanceKm, f.faultName, 'S1M', faultLocationKey) ?? baseS1M;

      ssD = Math.max(ssD, fSSD);
      s1D = Math.max(s1D, fS1D);
      ssM = Math.max(ssM, fSSM);
      s1M = Math.max(s1M, fS1M);

      const fFa = getFa(fSSD, input.soilType).value;
      const fFv = getFv(fS1D, input.soilType).value;
      const fSds = fFa * fSSD;
      const fSd1 = fFv * fS1D;
      const fT0 = fSds > 0 ? Number((fSd1 / fSds).toFixed(3)) : 0;
      const fT0Damped = fSds * b1 > 0 ? (fSd1 * bs) / (fSds * b1) : fT0;

      const fFaM = getFa(fSSM, input.soilType).value;
      const fFvM = getFv(fS1M, input.soilType).value;
      const fSms = fFaM * fSSM;
      const fSm1 = fFvM * fS1M;
      const fT0Mce = fSms > 0 ? Number((fSm1 / fSms).toFixed(3)) : 0;
      const fT0MceDamped = fSms * b1 > 0 ? (fSm1 * bs) / (fSms * b1) : fT0Mce;

      preliminaryFaultDetails.push({
        name: f.faultName,
        distanceKm: f.distanceKm,
        SSD: fSSD,
        S1D: fS1D,
        SSM: fSSM,
        S1M: fS1M,
        Sds: fSds,
        Sd1: fSd1,
        T0: fT0,
        T0Damped: fT0Damped,
        Sms: fSms,
        Sm1: fSm1,
        T0Mce: fT0Mce,
        T0MceDamped: fT0MceDamped,
      });
    }
  }

  let faD: number | null = null;
  let fvD: number | null = null;
  let faM: number | null = null;
  let fvM: number | null = null;

  let Sds = 0.6;
  let Sd1 = 0;
  let T0 = 1.0;
  let Sms = 0.8;
  let Sm1 = 0;
  let T0Mce = 1.0;

  if (isTaipei) {
    Sds = 0.6;
    Sms = 0.8;
    T0 = taipeiSubzone === 1 ? 1.6 : taipeiSubzone === 2 ? 1.3 : 1.05;
    T0Mce = T0;
    Sd1 = Sds * T0;
    Sm1 = Sms * T0Mce;
  } else {
    const rFaD = getFa(ssD, input.soilType);
    const rFvD = getFv(s1D, input.soilType);
    const rFaM = getFa(ssM, input.soilType);
    const rFvM = getFv(s1M, input.soilType);

    if (rFaD.clamped || rFaM.clamped) {
      clampedWarnings.push('Ss 低於規範表 2-4(a) 下限 0.50，Fa 依 0.50 邊界值採計');
    }
    if (rFvD.clamped || rFvM.clamped) {
      clampedWarnings.push('S1 低於規範表 2-4(b) 下限 0.30，Fv 依 0.30 邊界值採計');
    }

    faD = rFaD.value;
    fvD = rFvD.value;
    faM = rFaM.value;
    fvM = rFvM.value;

    Sds = faD * ssD;
    Sd1 = fvD * s1D;
    T0 = Sds > 0 ? Number((Sd1 / Sds).toFixed(3)) : 0;

    Sms = faM * ssM;
    Sm1 = fvM * s1M;
    T0Mce = Sms > 0 ? Number((Sm1 / Sms).toFixed(3)) : 0;
  }

  const T0Damped = isTaipei
    ? (T0 * bs) / b1
    : Sds * b1 > 0
      ? (Sd1 * bs) / (Sds * b1)
      : T0;

  const T0MceDamped = isTaipei
    ? (T0Mce * bs) / b1
    : Sms * b1 > 0
      ? (Sm1 * bs) / (Sms * b1)
      : T0Mce;

  // Base (non-near-fault) parameters for V* and base curve comparison
  let baseFaD: number | null = null;
  let baseFvD: number | null = null;
  let baseFaM: number | null = null;
  let baseFvM: number | null = null;
  let baseSds: number | null = null;
  let baseSd1: number | null = null;
  let baseT0: number | null = null;
  let baseT0Damped: number | null = null;
  let baseSms: number | null = null;
  let baseSm1: number | null = null;
  let baseT0Mce: number | null = null;
  let baseT0MceDamped: number | null = null;

  if (nearFaultActive && !isTaipei) {
    baseFaD = getFa(baseSsD, input.soilType).value;
    baseFvD = getFv(baseS1D, input.soilType).value;
    baseSds = baseFaD * baseSsD;
    baseSd1 = baseFvD * baseS1D;
    baseT0 = baseSds > 0 ? Number((baseSd1 / baseSds).toFixed(3)) : 0;
    baseT0Damped = baseSds * b1 > 0 ? (baseSd1 * bs) / (baseSds * b1) : baseT0;

    baseFaM = getFa(baseSsM, input.soilType).value;
    baseFvM = getFv(baseS1M, input.soilType).value;
    baseSms = baseFaM * baseSsM;
    baseSm1 = baseFvM * baseS1M;
    baseT0Mce = baseSms > 0 ? Number((baseSm1 / baseSms).toFixed(3)) : 0;
    baseT0MceDamped = baseSms * b1 > 0 ? (baseSm1 * bs) / (baseSms * b1) : baseT0Mce;
  }

  // Structural parameters & period validation (§2.5: max static design period = 1.4 * empiricalPeriod)
  const buildingHeight = Math.max(1, Math.min(1000, input.buildingHeight || 30));
  const empiricalPeriod = calculateEmpiricalPeriod(buildingHeight, input.periodMethod);
  const maxAllowedPeriod = Number((empiricalPeriod * 1.4).toFixed(3));
  const parsedCustomT = input.customPeriod.trim() ? Number(input.customPeriod) : NaN;
  const hasValidDynamicT = Number.isFinite(parsedCustomT) && parsedCustomT > 0;
  const rawDynamicPeriod = hasValidDynamicT ? parsedCustomT : null;
  const periodSource: PeriodSource =
    input.periodSource ?? (hasValidDynamicT ? 'dynamic' : 'empirical');
  const customPeriodExceedsLimit =
    hasValidDynamicT && parsedCustomT > maxAllowedPeriod + 1e-9;

  let usedPeriod = empiricalPeriod;
  let periodSourceLabel = '經驗基本週期 T';

  if (periodSource === 'max_14') {
    usedPeriod = maxAllowedPeriod;
    periodSourceLabel = '規範上限 1.4T';
  } else if (periodSource === 'dynamic') {
    if (hasValidDynamicT) {
      if (input.bypassPeriodCap) {
        usedPeriod = Math.min(10, Math.max(0.01, parsedCustomT));
        periodSourceLabel = '動力週期（不受 1.4T 上限限制）';
      } else if (customPeriodExceedsLimit) {
        usedPeriod = maxAllowedPeriod;
        periodSourceLabel = `動力週期（輸入 ${parsedCustomT.toFixed(3)}s 超過 1.4T，依規範採 1.4T）`;
      } else {
        usedPeriod = Math.max(0.01, parsedCustomT);
        periodSourceLabel = '動力週期';
      }
    } else {
      usedPeriod = empiricalPeriod;
      periodSourceLabel = '經驗基本週期 T（未輸入動力週期）';
    }
  }

  const isCustomPeriod =
    periodSource === 'max_14' || (periodSource === 'dynamic' && hasValidDynamicT);

  const importanceFactor = getImportanceFactor(input.buildingClass);
  const alphaY = Math.max(0.5, Math.min(3.0, input.alphaY || 1.0));
  const weight = Math.max(0.1, input.weight || 1000);
  const { R, Ra, heightLimit, label: structuralSystemLabel } = getRaFactor(
    input.structuralSystemId,
    isTaipei,
    input.customR
  );
  const heightExceedsLimit = heightLimit !== null && buildingHeight > heightLimit;

  // Spectral accelerations at structure period T
  const saDStruct = calculateSaWithDamping(usedPeriod, Sds, Sd1, T0, bs, b1, isTaipei);
  const baseSaDStruct =
    nearFaultActive && !isTaipei && baseSds !== null && baseSd1 !== null && baseT0 !== null
      ? calculateSaWithDamping(usedPeriod, baseSds, baseSd1, baseT0, bs, b1, false)
      : saDStruct;
  const saMStruct = calculateSaWithDamping(usedPeriod, Sms, Sm1, T0Mce, bs, b1, isTaipei);

  // Fu & modified ratios (Formulas 2-12, 2-2, 2-13d)
  const fuDbe = calculateFu(usedPeriod, T0Damped, Ra);
  const fuMce = calculateFu(usedPeriod, T0MceDamped, R);

  const sadFuRatio = fuDbe > 0 ? saDStruct / fuDbe : saDStruct;
  const sadFuM = modifyRatio(sadFuRatio);

  const baseSadFuRatio = fuDbe > 0 ? baseSaDStruct / fuDbe : baseSaDStruct;
  const baseSadFuM = modifyRatio(baseSadFuRatio);

  const samFumRatio = fuMce > 0 ? saMStruct / fuMce : saMStruct;
  const samFumM = modifyRatio(samFumRatio);

  // Three seismic forces (Section 2.10)
  const V = (importanceFactor / (1.4 * alphaY)) * sadFuM * weight;
  const VStar = isTaipei
    ? ((importanceFactor * fuDbe) / (3.5 * alphaY)) * baseSadFuM * weight
    : ((importanceFactor * fuDbe) / (4.2 * alphaY)) * baseSadFuM * weight;
  const Vm = (importanceFactor / (1.4 * alphaY)) * samFumM * weight;

  const Vd = Math.max(V, VStar, Vm);
  let controllingKey: 'V' | 'V_star' | 'Vm' = 'V';
  let controllingFormula = 'V (公式 2-1)';
  if (Vd === VStar && VStar >= V && VStar >= Vm) {
    controllingKey = 'V_star';
    controllingFormula = isTaipei
      ? 'V* (公式 2-16b, 台北盆地)'
      : 'V* (公式 2-16a, 一般工址)';
  } else if (Vd === Vm && Vm >= V && Vm >= VStar) {
    controllingKey = 'Vm';
    controllingFormula = 'Vm (公式 2-16c)';
  }

  // 規範 2.11 節（地震力之豎向分配）與 2.15 節（傾倒力矩，表 2-8）
  const getOverturningTau = (storiesAbove: number): number => {
    if (storiesAbove <= 10) return 1.0;
    if (storiesAbove >= 20) return 0.8;
    return Number((1.0 - 0.02 * (storiesAbove - 10)).toFixed(6));
  };

  const rawCustomStories =
    Array.isArray(input.customStories) && input.customStories.length > 0
      ? input.customStories
          .slice(0, 80)
          .map((s) => ({
            storyHeight: Math.max(0.1, Number.isFinite(s.storyHeight) ? s.storyHeight : 3.0),
            weight: Math.max(0.01, Number.isFinite(s.weight) ? s.weight : 100),
          }))
      : null;

  const storyCount = rawCustomStories
    ? rawCustomStories.length
    : Math.max(
        1,
        Math.min(
          80,
          Math.round(
            Number.isFinite(input.storyCount) && input.storyCount > 0
              ? input.storyCount
              : Math.max(1, Math.round(buildingHeight / 3))
          )
        )
      );

  const isCustomStories = rawCustomStories !== null;
  const storyDefs = rawCustomStories
    ? rawCustomStories
    : Array.from({ length: storyCount }, () => ({
        storyHeight: buildingHeight / storyCount,
        weight: weight / storyCount,
      }));

  // 計算各層距基面高度 hx 與 Σ(Wi * hi)
  let runningElev = 0;
  const storyMeta = storyDefs.map((s, idx) => {
    runningElev += s.storyHeight;
    const level = idx + 1;
    const wh = s.weight * runningElev;
    return {
      level,
      floorLabel: level === storyCount ? 'RF' : `${level + 1}F`,
      storyLabel: `${level}F`,
      storyHeight: s.storyHeight,
      elevation: runningElev,
      weight: s.weight,
      wh,
    };
  });

  const totalStoryHeight = runningElev;
  const totalStoryWeight = storyMeta.reduce((acc, m) => acc + m.weight, 0);
  const sumWh = storyMeta.reduce((acc, m) => acc + m.wh, 0);

  // 公式 (2-17): 頂層外加集中橫力 Ft
  const ftApplied = usedPeriod > 0.7;
  const rawFt = ftApplied ? 0.07 * usedPeriod * Vd : 0;
  const ftCapped = ftApplied && rawFt > 0.25 * Vd;
  const ft = ftApplied ? Math.min(rawFt, 0.25 * Vd) : 0;
  const distributedForceTotal = Vd - ft;
  const ftFormulaNote = !ftApplied
    ? `T = ${usedPeriod.toFixed(3)}s ≤ 0.70s，依規範 2.11 節令 Ft = 0`
    : ftCapped
      ? `0.07 × T × Vd 超過上限，依規範 2.11 節採上限 0.25 Vd`
      : `Ft = 0.07 × ${usedPeriod.toFixed(3)} × ${Vd.toFixed(2)}（公式 2-17）`;

  // 公式 (2-18): 豎向分配地震力 Fx
  const baseRows = storyMeta.map((m) => {
    const whRatio = sumWh > 0 ? m.wh / sumWh : 1 / storyCount;
    const fx = distributedForceTotal * whRatio;
    const levelFt = m.level === storyCount ? ft : 0;
    const totalForce = fx + levelFt;
    return {
      ...m,
      whRatio,
      fx,
      ft: levelFt,
      totalForce,
    };
  });

  // 層剪力 Vx 與傾倒力矩 Mx（公式 2-21 & 表 2-8）
  const stories: StoryForceRow[] = baseRows.map((row, idx) => {
    let storyShear = 0;
    let overturningMomentUnreduced = 0;
    for (let j = idx; j < baseRows.length; j++) {
      storyShear += baseRows[j].totalForce;
      if (j > idx) {
        overturningMomentUnreduced += baseRows[j].totalForce * (baseRows[j].elevation - row.elevation);
      }
    }
    const storiesAbove = storyCount - row.level;
    const tau = getOverturningTau(storiesAbove);
    return {
      ...row,
      storyShear,
      storiesAbove,
      tau,
      overturningMomentUnreduced,
      overturningMoment: tau * overturningMomentUnreduced,
    };
  });

  const baseTau = getOverturningTau(storyCount);
  const baseOverturningMomentUnreduced = baseRows.reduce(
    (acc, r) => acc + r.totalForce * r.elevation,
    0
  );
  const baseOverturningMoment = baseTau * baseOverturningMomentUnreduced;
  const baseOverturningMomentNoFt =
    baseTau * baseRows.reduce((acc, r) => acc + r.fx * r.elevation, 0);
  const effectiveForceHeight = Vd > 0 ? baseOverturningMomentUnreduced / Vd : 0;
  const effectiveForceHeightRatio =
    totalStoryHeight > 0 ? effectiveForceHeight / totalStoryHeight : 0;

  const verticalDistribution: VerticalDistributionResult = {
    storyCount,
    isCustomStories,
    totalHeight: totalStoryHeight,
    totalWeight: totalStoryWeight,
    sumWh,
    baseShear: Vd,
    baseShearCoeff: totalStoryWeight > 0 ? Vd / totalStoryWeight : 0,
    ft,
    ftApplied,
    ftCapped,
    ftFormulaNote,
    distributedForceTotal,
    baseTau,
    baseOverturningMomentUnreduced,
    baseOverturningMoment,
    baseOverturningMomentNoFt,
    effectiveForceHeight,
    effectiveForceHeightRatio,
    stories,
  };

  // 規範 2.12 節：建築物地下部分之設計水平地震力（公式 2-16）
  const basementDepth = Math.max(0, Math.min(100, Number.isFinite(input.basementDepth) ? input.basementDepth : 10));
  const effectiveDepthM = Math.min(basementDepth, 20);
  const cappedAt20m = basementDepth > 20;
  const basementWeight = Math.max(0, Number.isFinite(input.basementWeight) ? input.basementWeight : 500);
  const moderateDivisor = isTaipei ? 3.5 : 4.2;
  const baseSdsUsed = nearFaultActive && !isTaipei && baseSds !== null ? baseSds : Sds;

  const calcBasementAtDepth = (h: number) => {
    const hEff = Math.min(Math.max(0, h), 20);
    const depthFactor = 1 - hEff / 40;
    const kDesign = 0.1 * depthFactor * Sds * importanceFactor;
    const kModerate = (0.1 * depthFactor * baseSdsUsed * importanceFactor) / moderateDivisor;
    const kMce = 0.1 * depthFactor * Sms * importanceFactor;
    return {
      depthM: h,
      effectiveDepthM: hEff,
      depthFactor,
      kDesign,
      kModerate,
      kMce,
    };
  };

  const currentBasement = calcBasementAtDepth(basementDepth);
  const standardDepths = [0, 3.5, 7.0, 10.5, 14.0, 20.0];
  const depthSet = new Set<number>(standardDepths);
  depthSet.add(Number(basementDepth.toFixed(2)));
  const depthTable = Array.from(depthSet)
    .sort((a, b) => a - b)
    .map(calcBasementAtDepth);

  const basementForce = {
    depthM: basementDepth,
    effectiveDepthM,
    cappedAt20m,
    depthFactor: currentBasement.depthFactor,
    basementWeight,
    baseSdsUsed,
    moderateDivisor,
    kDesign: currentBasement.kDesign,
    kModerate: currentBasement.kModerate,
    kMce: currentBasement.kMce,
    forceDesign: currentBasement.kDesign * basementWeight,
    forceModerate: currentBasement.kModerate * basementWeight,
    forceMce: currentBasement.kMce * basementWeight,
    depthTable,
  };

  // 規範 2.16.1 節：檢核容許層間相對側向位移角之地震力 V = [(I * Fu) / 4.2] * (SaD / Fu)_m * W
  const driftDivisor = 4.2;
  const vDrift = ((importanceFactor * fuDbe) / driftDivisor) * sadFuM * weight;
  const cDrift = weight > 0 ? vDrift / weight : 0;
  const scaleRatioToVd = Vd > 0 ? vDrift / Vd : 0;
  // 規範 2.16.2 節：設計地震非彈性位移放大倍數 1.4 * αy * Ra；建築物自留設最小間隔係數 0.6 * 1.4 * αy * Ra
  const inelasticAmplification = 1.4 * alphaY * Ra;
  const driftForce = {
    divisor: driftDivisor,
    formulaRef: '規範 2.16.1 節（V = (I·Fu/4.2)·(SaD/Fu)m·W）',
    vDrift,
    cDrift,
    scaleRatioToVd,
    allowableDriftAngle: 0.005,
    inelasticAmplification,
    separationMultiplier: 0.6 * inelasticAmplification,
  };

  // 規範 2.18 節解說：柱垂直地震力單位長度係數（明確區分臺北盆地、近斷層區域與一般工址）
  const availableFaultsForDistrict =
    !isTaipei && !isCustom ? getAvailableFaultsForDistrict(input.city, input.district) : [];
  const isNearFaultZone = !isTaipei && (nearFaultActive || availableFaultsForDistrict.length > 0);
  const verticalForce = calculateColumnVerticalForce({
    isTaipei,
    isNearFaultZone,
    nearFaultActive,
    city: input.city,
    district: input.district,
    Sds,
    importanceFactor,
    alphaY,
  });

  // Spectrum curves (DBE & MCE only; Taiwan Seismic Code §2.10.1 computes V* from DBE spectrum)
  const tMax = Math.max(
    3.0,
    Number(
      (
        Math.max(2.5 * Math.max(T0Damped, T0MceDamped, baseT0Damped ?? 0) + 1.5, usedPeriod + 0.5)
      ).toFixed(2)
    )
  );
  const keyPeriods = [
    0,
    0.2 * T0Damped,
    T0Damped,
    2.5 * T0Damped,
    0.2 * T0MceDamped,
    T0MceDamped,
    2.5 * T0MceDamped,
    usedPeriod,
  ];
  if (nearFaultActive && !isTaipei && baseT0Damped !== null) {
    keyPeriods.push(0.2 * baseT0Damped, baseT0Damped, 2.5 * baseT0Damped);
  }
  const tValues = generatePeriodGrid(tMax, keyPeriods);

  const saDValues = tValues.map((t) => calculateSaWithDamping(t, Sds, Sd1, T0, bs, b1, isTaipei));
  const saMValues = tValues.map((t) => calculateSaWithDamping(t, Sms, Sm1, T0Mce, bs, b1, isTaipei));

  const baseSaDValues =
    nearFaultActive && !isTaipei && baseSds !== null && baseSd1 !== null && baseT0 !== null
      ? tValues.map((t) => calculateSaWithDamping(t, baseSds!, baseSd1!, baseT0!, bs, b1, false))
      : null;

  const baseSaMValues =
    nearFaultActive && !isTaipei && baseSms !== null && baseSm1 !== null && baseT0Mce !== null
      ? tValues.map((t) => calculateSaWithDamping(t, baseSms!, baseSm1!, baseT0Mce!, bs, b1, false))
      : null;

  const faultDetails: FaultSpectrumDetail[] = preliminaryFaultDetails.map((fd) => ({
    ...fd,
    saDValues: tValues.map((t) => calculateSaWithDamping(t, fd.Sds, fd.Sd1, fd.T0, bs, b1, false)),
    saMValues: tValues.map((t) =>
      calculateSaWithDamping(t, fd.Sms, fd.Sm1, fd.T0Mce, bs, b1, false)
    ),
  }));

  return {
    isTaipei,
    taipeiSubzone,
    taipeiZoneLabel,
    locationLabel,
    city: input.city,
    district: input.district,
    village: input.village,
    soilType: input.soilType,
    soilLabel: isTaipei ? `${taipeiZoneLabel ?? '台北盆地'}（表 2-6(c)）` : SOIL_TYPES[input.soilType],
    baseSsD,
    baseS1D,
    baseSsM,
    baseS1M,
    ssD,
    s1D,
    ssM,
    s1M,
    faD,
    fvD,
    faM,
    fvM,
    baseFaD,
    baseFvD,
    baseFaM,
    baseFvM,
    clampedWarning: clampedWarnings.length > 0 ? clampedWarnings.join('；') : null,
    dampingRatio,
    bs,
    b1,
    Sds,
    Sd1,
    SdsDamped: Sds / bs,
    T0,
    T0Damped,
    tsD: 0.2 * T0Damped,
    tlD: 2.5 * T0Damped,
    Sms,
    Sm1,
    SmsDamped: Sms / bs,
    T0Mce,
    T0MceDamped,
    tsM: 0.2 * T0MceDamped,
    tlM: 2.5 * T0MceDamped,
    moderateDivisor,
    buildingHeight,
    periodMethod: input.periodMethod,
    periodSource,
    periodSourceLabel,
    empiricalPeriod,
    rawDynamicPeriod,
    usedPeriod,
    isCustomPeriod,
    customPeriodExceedsLimit,
    maxAllowedPeriod,
    buildingClass: input.buildingClass,
    importanceFactor,
    alphaY,
    structuralSystemLabel,
    R,
    Ra,
    heightLimit,
    heightExceedsLimit,
    weight,
    saDStruct,
    baseSaDStruct,
    saMStruct,
    fuDbe,
    fuMce,
    sadFuRatio,
    sadFuM,
    baseSadFuRatio,
    baseSadFuM,
    samFumRatio,
    samFumM,
    V,
    VStar,
    Vm,
    Vd,
    controllingKey,
    controllingFormula,
    verticalDistribution,
    basementForce,
    driftForce,
    verticalForce,
    nearFaultActive,
    faultDetails,
    baseSds,
    baseSd1,
    baseT0,
    baseT0Damped,
    baseSms,
    baseSm1,
    baseT0Mce,
    baseT0MceDamped,
    tMax,
    tValues,
    saDValues,
    saMValues,
    baseSaDValues,
    baseSaMValues,
  };
}

/** 地質 Vs30 剪力波速與地盤分類計算（規範 2.4 節公式 2-5a, 2-5b, 2-5c） */
export function calculateVs30(layers: SoilLayerInput[]): Vs30Result | { error: string } {
  const valid: Array<{ thickness: number; value: number; type: SoilLayerInput['type'] }> = [];

  for (const layer of layers) {
    const tStr = layer.thickness.trim();
    const vStr = layer.value.trim();
    if (!tStr && !vStr) continue;
    const thickness = Number(tStr);
    const value = Number(vStr);
    if (!Number.isFinite(thickness) || thickness <= 0) {
      return { error: '各土層厚度必須為大於 0 的有效數值。' };
    }
    if (!Number.isFinite(value) || value <= 0) {
      return { error: '各土層參數（qu、SPT-N 值或實測波速 Vsi）必須大於 0。' };
    }
    valid.push({ thickness, value, type: layer.type });
  }

  if (valid.length === 0) {
    return { error: '請至少輸入一層有效的土層厚度與參數。' };
  }

  const totalInputThickness = valid.reduce((acc, item) => acc + item.thickness, 0);
  const truncatedAt30m = totalInputThickness > 30;
  const insufficientDepth = totalInputThickness < 30;

  let sumDi = 0;
  let sumDiOverVsi = 0;
  const results: SoilLayerResult[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < valid.length; i++) {
    const item = valid[i];
    let di = item.thickness;
    if (sumDi + di > 30) {
      di = 30 - sumDi;
    }
    if (di <= 0) break;

    let vsi: number;
    let formulaLabel: string;
    let warning: string | undefined;

    if (item.type === 'cohesive_qu') {
      // 公式 (2-5b)：粘性土層 (N < 2)，Vsi = 120 * qu^0.36 (qu: kgf/cm²)
      vsi = 120 * Math.pow(item.value, 0.36);
      formulaLabel = '120·qu^0.36 (2-5b)';
    } else if (item.type === 'cohesive') {
      // 公式 (2-5b)：粘性土層 (2 <= N <= 25)，Vsi = 100 * N^(1/3)
      vsi = 100 * Math.pow(item.value, 1 / 3);
      formulaLabel = '100·N^(1/3) (2-5b)';
      if (item.value < 2) {
        warning = `第 ${i + 1} 層黏性土 N = ${item.value} < 2，依公式 (2-5b) 應改選「黏性土層 (N<2，qu)」並輸入單壓無圍壓縮強度 qu (kgf/cm²)。`;
      } else if (item.value > 25) {
        warning = `第 ${i + 1} 層黏性土 N = ${item.value} 超出公式 (2-5b) 適用範圍 (2 ≤ N ≤ 25)，建議確認土層性質或改採實測波速 Vsi。`;
      }
    } else if (item.type === 'sandy') {
      // 公式 (2-5c)：砂質土層 (1 <= N <= 50)，Vsi = 80 * N^(1/3)
      vsi = 80 * Math.pow(item.value, 1 / 3);
      formulaLabel = '80·N^(1/3) (2-5c)';
      if (item.value < 1 || item.value > 50) {
        warning = `第 ${i + 1} 層砂質土 N = ${item.value} 超出公式 (2-5c) 適用範圍 (1 ≤ N ≤ 50)，建議確認土層性質或改採實測波速 Vsi。`;
      }
    } else {
      // 2.4 節：直接使用實際量測剪力波速 Vsi (m/s)
      vsi = item.value;
      formulaLabel = '實測波速 (2.4節)';
    }

    if (warning) {
      warnings.push(warning);
    }

    sumDi += di;
    sumDiOverVsi += di / vsi;
    results.push({
      index: i + 1,
      type: item.type,
      usedThickness: di,
      value: item.value,
      vsi,
      formulaLabel,
      warning,
    });

    if (sumDi >= 30) break;
  }

  const vs30 = sumDi / sumDiOverVsi;
  let soilClass: 1 | 2 | 3 = 3;
  let soilName = '第三類地盤 (軟弱地盤)';
  if (vs30 >= 270) {
    soilClass = 1;
    soilName = '第一類地盤 (堅實地盤)';
  } else if (vs30 >= 180) {
    soilClass = 2;
    soilName = '第二類地盤 (普通地盤)';
  }

  return {
    layers: results,
    totalInputThickness,
    usedThickness: sumDi,
    truncatedAt30m,
    insufficientDepth,
    warnings,
    sumDiOverVsi,
    vs30,
    soilClass,
    soilName,
  };
}

/**
 * 依據模組 01 `calculateSpectrum()` 之完整結果，計算任意週期 T 的彈性設計譜加速度 SaD(T)、
 * 結構系統地震力折減係數 Fu(T) 與設計水平譜加速度係數 Sa_design(T) = I / (1.4 * αy) * (SaD / Fu)_m。
 * 供模組 04（3D FEM）等反應譜分析模組共用，確保與模組 01 規範計算 100% 一致。
 */
export function evaluateDesignSpectrumPoint(
  result: SpectrumResult,
  periodSec: number
): { SaElasticG: number; Fu: number; SaDesignG: number } {
  const safeT = Math.max(0, periodSec);
  const SaElasticG = calculateSaWithDamping(
    safeT,
    result.Sds,
    result.Sd1,
    result.T0,
    result.bs,
    result.b1,
    result.isTaipei
  );
  const Fu = calculateFu(safeT, result.T0Damped, result.Ra);
  const rawRatio = Fu > 1e-9 ? SaElasticG / Fu : SaElasticG;
  const modRatio = modifyRatio(rawRatio);
  const SaDesignG = (result.importanceFactor / (1.4 * result.alphaY)) * modRatio;
  return { SaElasticG, Fu, SaDesignG };
}

