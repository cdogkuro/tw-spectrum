import {
  CPC3_PARALLEL,
  INTERNAL_PRESSURE_COEFF,
  OUTLYING_ISLANDS,
  RETURN_PERIOD_GAMMA,
  ROOF_CP_BASE,
  ROOF_CP_POSITIVE,
  TABLE_223,
  TABLE_224_CPC1_H,
  TABLE_224_CPC2_V,
  TABLE_23A,
  TABLE_23B,
  TABLE_23C,
  TERRAIN_PARAMS,
  USAGE_FACTORS,
  WIND_SPEED_ZONES,
} from '../data/windCodeData';
import type {
  AlongwindLevelResult,
  ComparisonMetric,
  CrosswindResult,
  DirectionLoadResult,
  FloorTributaryZone,
  GeneralRoofResult,
  GeneralWindResult,
  GustFlexibleResult,
  GustRigidResult,
  InternalPressureCase,
  LowRiseEligibilityResult,
  LowRiseInput,
  LowRiseLevelResult,
  LowRiseRoofResult,
  LowRiseWindResult,
  SurfaceCaseResult,
  SurfaceForceResult,
  SurfacePressureModel,
  SurfacePressureRangeLevel,
  TerrainCategory,
  TopoComponents,
  TopoFeature,
  TorsionLevelResult,
  TorsionResult,
  WindCalculationResult,
  WindDirectionKey,
  WindFormState,
  WindInput,
  WindSurfaceInput,
} from '../types/wind';

// =============================================================================
//  查詢工具：縣市 / 行政區 / 外島基本設計風速 V10(C)
// =============================================================================

export function getCountyList(): string[] {
  const counties = new Set<string>();
  for (const zone of WIND_SPEED_ZONES) {
    for (const county of Object.keys(zone.counties)) {
      counties.add(county);
    }
  }
  counties.delete('桃園縣');
  return Array.from(counties).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
}

export function getDistrictList(county: string): string[] {
  const districts: string[] = [];
  let wholeCounty = false;
  for (const zone of WIND_SPEED_ZONES) {
    const names =
      zone.counties[county] ?? (county === '桃園市' ? zone.counties['桃園縣'] : undefined);
    if (names) {
      if (names.includes('*')) {
        wholeCounty = true;
      } else {
        districts.push(...names);
      }
    }
  }
  if (wholeCounty) {
    return ['（全部行政區）'];
  }
  return Array.from(new Set(districts)).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
}

export function lookupBasicWindSpeed(county: string, district = ''): number | null {
  const aliases = county === '桃園市' || county === '桃園縣' ? ['桃園市', '桃園縣'] : [county];
  const normalizedDistrict = district === '（全部行政區）' ? '' : district;
  for (const zone of WIND_SPEED_ZONES) {
    for (const name of aliases) {
      const names = zone.counties[name];
      if (!names) continue;
      if (names.includes('*')) return zone.speed;
      if (normalizedDistrict && names.includes(normalizedDistrict)) return zone.speed;
    }
  }
  return null;
}

export function windSpeedForReturnPeriod(v10c: number, years: number): number {
  if (years in RETURN_PERIOD_GAMMA) {
    return RETURN_PERIOD_GAMMA[years] * v10c;
  }
  const n = years;
  const ratio =
    0.36 - 0.13 * Math.log(-Math.log(1.0 + 4.22 * Math.log((n * 12.0 - 1.0) / (n * 12.0))));
  return ratio * v10c;
}

// =============================================================================
//  基礎數學工具
// =============================================================================

function interpTable(points: Array<[number, number]>, x: number): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  if (x <= sorted[0][0]) return sorted[0][1];
  if (x >= sorted[sorted.length - 1][0]) return sorted[sorted.length - 1][1];
  for (let i = 0; i < sorted.length - 1; i++) {
    const [x0, y0] = sorted[i];
    const [x1, y1] = sorted[i + 1];
    if (x >= x0 && x <= x1) {
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return sorted[sorted.length - 1][1];
}

function isClose(a: number, b: number, relTol = 1e-9, absTol = 0.0): boolean {
  return Math.abs(a - b) <= Math.max(relTol * Math.max(Math.abs(a), Math.abs(b)), absTol);
}

// =============================================================================
//  2.6、2.7 風速壓與風速壓地況係數 K(z)
// =============================================================================

export function KzCoefficient(z: number, terrain: TerrainCategory): number {
  const p = TERRAIN_PARAMS[terrain];
  const zUse = Math.min(Math.max(z, 5.0), p.zg);
  return 2.774 * Math.pow(zUse / p.zg, 2.0 * p.alpha);
}

export function velocityPressure(
  z: number,
  terrain: TerrainCategory,
  v10c: number,
  I: number,
  Kzt = 1.0
): number {
  return 0.06 * KzCoefficient(z, terrain) * Kzt * Math.pow(I * v10c, 2);
}

export function meanHourlyWindSpeed(z: number, terrain: TerrainCategory, v10c: number): number {
  const p = TERRAIN_PARAMS[terrain];
  const zUse = Math.min(Math.max(z, 0.0), p.zg);
  return p.b * Math.pow(zUse / 10.0, p.alpha) * v10c;
}

export function designWindSpeed(z: number, terrain: TerrainCategory, v10c: number): number {
  const p = TERRAIN_PARAMS[terrain];
  const zUse = Math.min(Math.max(z, 0.0), p.zg);
  return 1.666 * Math.pow(zUse / p.zg, p.alpha) * v10c;
}

// =============================================================================
//  2.6 / 2.8 地形係數 Kzt（表 2.3(a)(b)(c)）
// =============================================================================

export function topographicComponents(
  H: number,
  Lh: number,
  x: number,
  z: number,
  terrain: TerrainCategory,
  feature: TopoFeature = 'ridge'
): TopoComponents {
  if (Lh <= 0) {
    return { K1: 0.0, K2: 0.0, K3: 0.0, Kzt: 1.0, applicable: false };
  }
  const HL = H / Lh;
  if (HL < 0.2) {
    return { K1: 0.0, K2: 0.0, K3: 0.0, Kzt: 1.0, applicable: false };
  }
  let LhEff = Lh;
  let HLk1 = HL;
  if (HL > 0.5) {
    HLk1 = 0.5;
    LhEff = 2.0 * H;
  }

  const terrKey: 'AB' | 'C' = terrain === 'C' ? 'C' : 'AB';
  const K1 = interpTable(TABLE_23A[feature][terrKey], HLk1);
  const k2Key: 'cliff' | 'other' = feature === 'cliff' ? 'cliff' : 'other';
  const K2 = interpTable(TABLE_23B[k2Key], x / LhEff);
  const K3 = interpTable(TABLE_23C[feature], z / LhEff);
  const Kzt = Math.pow(1.0 + K1 * K2 * K3, 2);
  return { K1, K2, K3, Kzt, applicable: true };
}

export function topographicFactor(
  H: number,
  Lh: number,
  x: number,
  z: number,
  terrain: TerrainCategory,
  feature: TopoFeature = 'ridge'
): number {
  return topographicComponents(H, Lh, x, z, terrain, feature).Kzt;
}

// =============================================================================
//  2.7 陣風反應因子 G / Gf
// =============================================================================

export function turbulenceIntensity(zbar: number, terrain: TerrainCategory): number {
  const c = TERRAIN_PARAMS[terrain].c;
  return c * Math.pow(10.0 / zbar, 1.0 / 6.0);
}

export function integralLengthScale(zbar: number, terrain: TerrainCategory): number {
  const p = TERRAIN_PARAMS[terrain];
  return p.lambda * Math.pow(zbar / 10.0, p.epsilon);
}

export function backgroundResponse(B: number, h: number, Lz: number): number {
  return Math.sqrt(1.0 / (1.0 + 0.63 * Math.pow((B + h) / Lz, 0.63)));
}

export function gustFactorRigid(h: number, B: number, terrain: TerrainCategory): GustRigidResult {
  const p = TERRAIN_PARAMS[terrain];
  const zbar = Math.max(0.6 * h, p.zmin);
  const Iz = turbulenceIntensity(zbar, terrain);
  const Lz = integralLengthScale(zbar, terrain);
  const Q = backgroundResponse(B, h, Lz);
  const gQ = 3.4;
  const gV = 3.4;
  const G = (1.927 * (1.0 + 1.7 * gQ * Iz * Q)) / (1.0 + 1.7 * gV * Iz);
  return { G, zbar, Iz, Lz, Q };
}

export function gustFactorFlexible(
  h: number,
  B: number,
  L: number,
  terrain: TerrainCategory,
  fn: number,
  v10c: number,
  beta: number
): GustFlexibleResult {
  const p = TERRAIN_PARAMS[terrain];
  const zbar = Math.max(0.6 * h, p.zmin);
  const Iz = turbulenceIntensity(zbar, terrain);
  const Lz = integralLengthScale(zbar, terrain);
  const Q = backgroundResponse(B, h, Lz);
  const Vz = meanHourlyWindSpeed(zbar, terrain, v10c);

  const gQ = 3.4;
  const gV = 3.4;
  const lnArg = Math.max(3600.0 * fn, 1.0001);
  const lnTerm = Math.sqrt(2.0 * Math.log(lnArg));
  const gR = lnTerm + 0.577 / lnTerm;

  const N1 = (fn * Lz) / Vz;
  const Rn = (7.47 * N1) / Math.pow(1.0 + 10.3 * N1, 5.0 / 3.0);

  const Rj = (eta: number): number => {
    if (eta <= 1e-8) return 1.0;
    return 1.0 / eta - (1.0 / (2.0 * eta * eta)) * (1.0 - Math.exp(-2.0 * eta));
  };

  const Rh = Rj((4.6 * fn * h) / Vz);
  const RB = Rj((4.6 * fn * B) / Vz);
  const RL = Rj((15.4 * fn * L) / Vz);

  const R = Math.sqrt((1.0 / beta) * Rn * Rh * RB * (0.53 + 0.47 * RL));
  const Gf =
    (1.927 * (1.0 + 1.7 * Iz * Math.sqrt(gQ * gQ * Q * Q + gR * gR * R * R))) /
    (1.0 + 1.7 * gV * Iz);

  return {
    Gf,
    zbar,
    Iz,
    Lz,
    Q,
    R,
    Rn,
    Rh,
    RB,
    RL,
    gR,
    Vz,
    N1,
    resonance_used_in_Gf: true,
  };
}

// =============================================================================
//  表 2.4、表 2.5 外風壓係數 Cp 與表 2.17 內風壓折減 Ri
// =============================================================================

export function cpWindwardWall(): number {
  return 0.8;
}

export function cpLeewardWall(L: number, B: number): number {
  const lb = L / B;
  if (lb <= 1.0) return -0.5;
  if (lb >= 4.0) return -0.2;
  return interpTable(
    [
      [0.0, -0.5],
      [1.0, -0.5],
      [2.0, -0.3],
      [4.0, -0.2],
    ],
    lb
  );
}

export function cpSideWall(): number {
  return -0.7;
}

function interpRoofSurface(
  surface: Array<{ ratio: number; points: Array<[number, number]> }>,
  hOverL: number,
  thetaDeg: number
): number {
  const ratio = Math.min(Math.max(hOverL, 0.3), 1.5);
  const theta = Math.max(thetaDeg, 0.0);
  if (theta >= 60.0) {
    return 0.01 * theta;
  }
  const valuesByRatio: Array<[number, number]> = surface.map((row) => [
    row.ratio,
    interpTable(row.points, theta),
  ]);
  return interpTable(valuesByRatio, ratio);
}

export function cpRoofPerpendicular(hOverL: number, thetaDeg: number): number[] {
  const negative = interpRoofSurface(ROOF_CP_BASE, hOverL, thetaDeg);
  const positive = interpRoofSurface(ROOF_CP_POSITIVE, hOverL, thetaDeg);
  const values = [negative];
  if (!isClose(positive, negative, 0.0, 1e-9)) {
    values.push(positive);
  }
  return values;
}

export function cpRoofParallel(h: number, B: number, L: number): number {
  return h / L <= 2.5 && h / B <= 2.5 ? -0.7 : -0.8;
}

export function internalPressureReduction(volume: number, totalOpeningArea: number): number {
  if (volume <= 0.0 || totalOpeningArea <= 0.0) {
    return 1.0;
  }
  return Math.min(0.5 * (1.0 + 1.0 / (1.0 + volume / (6950.0 * totalOpeningArea))), 1.0);
}

// =============================================================================
//  表 2.23、表 2.24 低矮建築物係數
// =============================================================================

export function lambdaLowRise(h: number, terrain: TerrainCategory): number {
  return interpTable(TABLE_223[terrain], h);
}

export function cpcStar(thetaDeg: number, direction: 'perp_h' | 'perp_v' | 'parallel'): number {
  if (direction === 'perp_h') return interpTable(TABLE_224_CPC1_H, thetaDeg);
  if (direction === 'perp_v') return interpTable(TABLE_224_CPC2_V, thetaDeg);
  return CPC3_PARALLEL;
}

// =============================================================================
//  文字解析工具（逐表面 CSV、自訂樓高）
// =============================================================================

export function parseStoryHeightText(raw: string): number[] {
  const normalized = raw
    .trim()
    .replace(/，/g, ',')
    .replace(/;/g, ',')
    .replace(/；/g, ',')
    .replace(/\n/g, ',');
  if (!normalized) {
    throw new Error('請輸入各層樓高。');
  }
  const parts = normalized.split(',').map((p) => p.trim());
  if (parts.some((p) => !p)) {
    throw new Error('自訂樓高中有空白項目，請檢查分隔符號。');
  }
  const heights = parts.map((p) => {
    const val = Number(p);
    if (!Number.isFinite(val)) {
      throw new Error('自訂樓高必須全部為數值。');
    }
    return val;
  });
  if (heights.some((h) => h <= 0.0)) {
    throw new Error('每一層自訂樓高都必須大於 0。');
  }
  return heights;
}

export function parseSurfaceCsv(text: string): WindSurfaceInput[] {
  const surfaces: WindSurfaceInput[] = [];
  const aliases: Record<string, WindDirectionKey> = {
    primary: 'primary',
    p: 'primary',
    主向: 'primary',
    orthogonal: 'orthogonal',
    o: 'orthogonal',
    正交: 'orthogonal',
  };
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const line = lines[idx].trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length !== 9 && parts.length !== 10) {
      throw new Error(`逐表面資料第 ${lineNumber} 列須有 9 或 10 欄，目前為 ${parts.length} 欄`);
    }
    const direction = aliases[parts[0].toLowerCase()];
    if (!direction) {
      throw new Error(`逐表面資料第 ${lineNumber} 列方向須為 primary 或 orthogonal`);
    }
    const values: number[] = [];
    for (let j = 2; j < 9; j++) {
      const v = Number(parts[j]);
      if (!Number.isFinite(v)) {
        throw new Error(`逐表面資料第 ${lineNumber} 列包含非數值欄位`);
      }
      values.push(v);
    }
    const modelRaw = parts.length === 10 ? parts[9].toLowerCase() : 'cp';
    surfaces.push({
      name: parts[1],
      direction,
      z: values[0],
      q_height: values[1],
      area: values[2],
      Cp: values[3],
      normal_D: values[4],
      normal_L: values[5],
      normal_V: values[6],
      pressure_model: modelRaw as SurfacePressureModel,
    });
  }
  return surfaces;
}

function fmtCsvNum(v: number): string {
  if (!Number.isFinite(v)) return '0';
  return String(Number(v.toFixed(6)));
}

export function serializeSurfacesToCsv(surfaces: WindSurfaceInput[]): string {
  return surfaces
    .map((s) => {
      const safeName = (s.name.trim() || '未命名表面').replace(/,/g, '、');
      const cols = [
        s.direction,
        safeName,
        fmtCsvNum(s.z),
        fmtCsvNum(s.q_height),
        fmtCsvNum(s.area),
        fmtCsvNum(s.Cp),
        fmtCsvNum(s.normal_D),
        fmtCsvNum(s.normal_L),
        fmtCsvNum(s.normal_V),
      ];
      if (s.pressure_model === 'net') {
        cols.push('net');
      }
      return cols.join(',');
    })
    .join('\n');
}

export function generateDefaultRectangularSurfaces(form: WindFormState): WindSurfaceInput[] {
  let h = form.h;
  let n_levels = Math.max(1, Math.round(form.n_levels));
  let story_heights: number[] | null = null;
  if (form.storyHeightMode === 'custom') {
    story_heights = parseStoryHeightText(form.storyHeightsText);
    h = Number(story_heights.reduce((s, v) => s + v, 0).toFixed(6));
    n_levels = story_heights.length;
  }
  const zones = floorTributaryZones(h, n_levels, story_heights);
  const buildDir = (
    direction: WindDirectionKey,
    width: number,
    depth: number
  ): WindSurfaceInput[] => {
    const cp_leeward = cpLeewardWall(depth, width);
    const cp_side = cpSideWall();
    const list: WindSurfaceInput[] = [];
    for (const zone of zones) {
      const z_floor = Number(zone.elevation.toFixed(4));
      const trib = zone.tributary_height;
      const suffix = `${zone.floor}`;
      list.push(
        {
          name: `迎風牆${suffix}`,
          direction,
          z: z_floor,
          q_height: z_floor,
          area: Number((width * trib).toFixed(4)),
          Cp: cpWindwardWall(),
          normal_D: 1,
          normal_L: 0,
          normal_V: 0,
          pressure_model: 'cp',
        },
        {
          name: `背風牆${suffix}`,
          direction,
          z: z_floor,
          q_height: Number(h.toFixed(4)),
          area: Number((width * trib).toFixed(4)),
          Cp: Number(cp_leeward.toFixed(4)),
          normal_D: -1,
          normal_L: 0,
          normal_V: 0,
          pressure_model: 'cp',
        },
        {
          name: `側牆+${suffix}`,
          direction,
          z: z_floor,
          q_height: Number(h.toFixed(4)),
          area: Number((depth * trib).toFixed(4)),
          Cp: cp_side,
          normal_D: 0,
          normal_L: 1,
          normal_V: 0,
          pressure_model: 'cp',
        },
        {
          name: `側牆-${suffix}`,
          direction,
          z: z_floor,
          q_height: Number(h.toFixed(4)),
          area: Number((depth * trib).toFixed(4)),
          Cp: cp_side,
          normal_D: 0,
          normal_L: -1,
          normal_V: 0,
          pressure_model: 'cp',
        }
      );
    }
    return list;
  };

  return [
    ...buildDir('primary', form.B, form.L),
    ...buildDir('orthogonal', form.L, form.B),
  ];
}

/**
 * 檢查表單目前的 surfaceCsvText 是否完全等於依該表單幾何自動產生的預設矩形表面
 */
export function isAutoRectangularSurfaceCsv(form: WindFormState): boolean {
  const trimmed = form.surfaceCsvText.trim();
  if (!trimmed) return false;
  try {
    const parsed = parseSurfaceCsv(trimmed);
    if (parsed.length === 0) return false;
    const generatedCsv = serializeSurfacesToCsv(generateDefaultRectangularSurfaces(form)).trim();
    return serializeSurfacesToCsv(parsed).trim() === generatedCsv;
  } catch {
    return false;
  }
}

// =============================================================================
//  內部共用計算邏輯
// =============================================================================

interface TopoCapableInput {
  terrain: TerrainCategory;
  topo_feature: TopoFeature | null;
  topo_H: number;
  topo_Lh: number;
  topo_x: number;
  topo_site_qualified: boolean;
  Kzt?: number;
  Kzt_h?: number;
}

function topographyQualifies(inp: TopoCapableInput): boolean {
  if (!inp.topo_feature) return false;
  const minimumH = inp.terrain === 'C' ? 4.5 : 18.0;
  return (
    inp.topo_site_qualified &&
    inp.topo_H > minimumH &&
    inp.topo_Lh > 0.0 &&
    inp.topo_H / inp.topo_Lh >= 0.2
  );
}

export function kztAtHeight(inp: TopoCapableInput, z: number): number {
  if (topographyQualifies(inp) && inp.topo_feature) {
    return topographicFactor(inp.topo_H, inp.topo_Lh, inp.topo_x, z, inp.terrain, inp.topo_feature);
  }
  return inp.Kzt ?? inp.Kzt_h ?? 1.0;
}

export function estimateNaturalFrequency(h: number): number {
  return 22.86 / h;
}

function topographicWarnings(inp: TopoCapableInput): string[] {
  if (!inp.topo_feature) return [];
  const warnings: string[] = [];
  const minimumH = inp.terrain === 'C' ? 4.5 : 18.0;
  if (inp.topo_H <= minimumH) {
    warnings.push(
      `特殊地形高度 H=${inp.topo_H.toFixed(2)} m 未大於地況 ${inp.terrain} 所需 ${minimumH.toFixed(1)} m；本次未套用特殊地形 Kzt。`
    );
  }
  if (inp.topo_Lh <= 0.0 || inp.topo_H / inp.topo_Lh < 0.2) {
    warnings.push(
      '特殊地形 H/Lh < 0.2，依 2.6 節不產生表 2.3 地形加速；本次未套用特殊地形 Kzt。'
    );
  }
  if (!inp.topo_site_qualified) {
    warnings.push(
      '尚未確認地形高度突出、上風側 100H／3.22 km 隔離及最陡坡來風等 2.6 節適用條件；本次未套用特殊地形 Kzt。'
    );
  }
  return warnings;
}

export function floorTributaryZones(
  buildingHeight: number,
  nLevels: number,
  storyHeights: number[] | null = null
): FloorTributaryZone[] {
  let elevations: number[] = [];
  if (storyHeights !== null) {
    const heights = storyHeights.map((v) => Number(v));
    if (heights.length === 0) {
      throw new Error('自訂樓高至少須輸入一層');
    }
    if (heights.some((h) => !Number.isFinite(h) || h <= 0.0)) {
      throw new Error('每一層自訂樓高都必須大於 0');
    }
    if (heights.length !== nLevels) {
      throw new Error('自訂樓高筆數必須與沿高度分層數 n_levels 相同');
    }
    const heightSum = heights.reduce((acc, v) => acc + v, 0);
    const tolerance = Math.max(1e-6, Math.abs(buildingHeight) * 1e-6);
    if (Math.abs(heightSum - buildingHeight) > tolerance) {
      throw new Error(
        `自訂樓高總和 ${heightSum.toFixed(3)} m 必須等於建築物高度 ${buildingHeight.toFixed(3)} m`
      );
    }
    let elev = 0.0;
    for (const h of heights) {
      elev += h;
      elevations.push(elev);
    }
    elevations[elevations.length - 1] = buildingHeight;
  } else {
    const n = Math.max(1, nLevels);
    const spacing = buildingHeight / n;
    elevations = Array.from({ length: n }, (_, index) => (index + 1) * spacing);
  }

  const n = elevations.length;
  const zones: FloorTributaryZone[] = [];
  for (let index = 0; index < n; index++) {
    const elevation = elevations[index];
    const lowerElevation = index > 0 ? elevations[index - 1] : 0.0;
    const lowerBoundary = 0.5 * (lowerElevation + elevation);
    const upperBoundary =
      index + 1 < n ? 0.5 * (elevation + elevations[index + 1]) : elevation;
    zones.push({
      floor: index + 1,
      elevation,
      lower_boundary: lowerBoundary,
      upper_boundary: upperBoundary,
      tributary_height: upperBoundary - lowerBoundary,
    });
  }
  return zones;
}

function alongwindWallLoads(
  inp: WindInput,
  G: number,
  width: number,
  depth: number,
  internalCases: Record<'positive' | 'negative', InternalPressureCase>
): DirectionLoadResult {
  const q_h = velocityPressure(inp.h, inp.terrain, inp.v10c, inp.I, kztAtHeight(inp, inp.h));
  const cp_w = cpWindwardWall();
  const cp_l = cpLeewardWall(depth, width);
  const qi_gcpi_pos = internalCases.positive.q_i * internalCases.positive.GCpi;
  const qi_gcpi_neg = internalCases.negative.q_i * internalCases.negative.GCpi;
  const levels: AlongwindLevelResult[] = [];
  let totalShear = 0.0;
  let totalMoment = 0.0;
  let totalMeanShear = 0.0;

  for (const zone of floorTributaryZones(inp.h, inp.n_levels, inp.story_heights)) {
    const z_top = zone.elevation;
    const z_bot = zone.lower_boundary;
    const z_upper = zone.upper_boundary;
    const tributary_height = zone.tributary_height;
    const z_mid = z_top;
    const kzt_z = kztAtHeight(inp, z_top);
    const q_z = velocityPressure(z_top, inp.terrain, inp.v10c, inp.I, kzt_z);
    // 表 2.4 外風壓：迎風面 q(z)·G(f)·Cp,w，背風面 q(h)·G(f)·Cp,l
    const p_windward_ext = q_z * G * cp_w;
    const p_leeward_ext = q_h * G * cp_l;
    // 式 (2.1)/(2.2) 設計風壓：p = q·G(f)·Cp − qi·(GCpi)，依表 2.17 分別計算 +GCpi 與 −GCpi
    const p_windward_pos = p_windward_ext - qi_gcpi_pos;
    const p_leeward_pos = p_leeward_ext - qi_gcpi_pos;
    const p_windward_neg = p_windward_ext - qi_gcpi_neg;
    const p_leeward_neg = p_leeward_ext - qi_gcpi_neg;
    const p_windward = p_windward_pos;
    const p_leeward = p_leeward_pos;
    // 順風向淨設計風壓 = p1(z) − p2(z)（正、負內壓於相對牆面互消）
    const p_net = p_windward_pos - p_leeward_pos;
    const p_mean = q_z * cp_w - q_h * cp_l;
    const area = width * tributary_height;
    const W_Dz = p_net * area;
    const W_Dz_mean = p_mean * area;
    totalShear += W_Dz;
    totalMeanShear += W_Dz_mean;
    totalMoment += W_Dz * z_mid;
    levels.push({
      z_bot,
      z_top,
      z_mid,
      z_tributary_top: z_upper,
      tributary_height,
      Kzt: kzt_z,
      q_z,
      p_windward_ext,
      p_leeward_ext,
      p_windward_pos,
      p_leeward_pos,
      p_windward_neg,
      p_leeward_neg,
      p_windward,
      p_leeward,
      p_net,
      p_mean,
      area,
      W_Dz,
      W_Dz_mean,
    });
  }

  return {
    width,
    depth,
    calculation_method: 'simplified',
    cp_windward: cp_w,
    cp_leeward: cp_l,
    levels,
    base_shear_D: totalShear,
    base_shear_D_mean: totalMeanShear,
    overturning_moment_D: totalMoment,
  };
}

function defaultWallSurfaces(
  inp: WindInput,
  direction: WindDirectionKey,
  width: number,
  depth: number
): WindSurfaceInput[] {
  const cp_leeward = cpLeewardWall(depth, width);
  const cp_side = cpSideWall();
  const surfaces: WindSurfaceInput[] = [];
  for (const zone of floorTributaryZones(inp.h, inp.n_levels, inp.story_heights)) {
    const z_floor = zone.elevation;
    const tributary_height = zone.tributary_height;
    const suffix = `${zone.floor}`;
    surfaces.push(
      {
        name: `迎風牆${suffix}`,
        direction,
        z: z_floor,
        q_height: z_floor,
        area: width * tributary_height,
        Cp: cpWindwardWall(),
        normal_D: 1.0,
        normal_L: 0.0,
        normal_V: 0.0,
        pressure_model: 'cp',
      },
      {
        name: `背風牆${suffix}`,
        direction,
        z: z_floor,
        q_height: inp.h,
        area: width * tributary_height,
        Cp: cp_leeward,
        normal_D: -1.0,
        normal_L: 0.0,
        normal_V: 0.0,
        pressure_model: 'cp',
      },
      {
        name: `側牆+${suffix}`,
        direction,
        z: z_floor,
        q_height: inp.h,
        area: depth * tributary_height,
        Cp: cp_side,
        normal_D: 0.0,
        normal_L: 1.0,
        normal_V: 0.0,
        pressure_model: 'cp',
      },
      {
        name: `側牆-${suffix}`,
        direction,
        z: z_floor,
        q_height: inp.h,
        area: depth * tributary_height,
        Cp: cp_side,
        normal_D: 0.0,
        normal_L: -1.0,
        normal_V: 0.0,
        pressure_model: 'cp',
      }
    );
  }
  return surfaces;
}

function validateSurfaces(inp: WindInput, surfaces: WindSurfaceInput[]): void {
  const maximumHeight = inp.h + Math.max(inp.parapet_height, 0.0);
  surfaces.forEach((surface, i) => {
    const index = i + 1;
    if (surface.direction !== 'primary' && surface.direction !== 'orthogonal') {
      throw new Error(`第 ${index} 個表面 direction 必須為 primary 或 orthogonal`);
    }
    if (surface.area <= 0.0) {
      throw new Error(`表面「${surface.name}」面積必須大於 0`);
    }
    if (!(surface.z >= 0.0 && surface.z <= maximumHeight)) {
      throw new Error(`表面「${surface.name}」作用高度 z 必須介於 0 與建築／女兒牆頂端高度`);
    }
    if (!(surface.q_height > 0.0 && surface.q_height <= maximumHeight)) {
      throw new Error(
        `表面「${surface.name}」風速壓高度必須大於 0 且不高於建築／女兒牆頂端高度`
      );
    }
    if (surface.pressure_model !== 'cp' && surface.pressure_model !== 'net') {
      throw new Error(`表面「${surface.name}」pressure_model 必須為 cp 或 net`);
    }
    const norm = Math.hypot(surface.normal_D, surface.normal_L, surface.normal_V);
    if (!isClose(norm, 1.0, 1e-4, 1e-4)) {
      throw new Error(`表面「${surface.name}」內法向量長度須為 1，目前為 ${norm.toFixed(5)}`);
    }
  });
}

function surfaceWallLoads(
  inp: WindInput,
  G: number,
  width: number,
  depth: number,
  direction: WindDirectionKey,
  surfaces: WindSurfaceInput[],
  internalCases: Record<'positive' | 'negative', InternalPressureCase>
): DirectionLoadResult {
  const selected = surfaces.filter((s) => s.direction === direction);
  if (selected.length === 0) {
    throw new Error(`逐表面模式缺少 ${direction} 來風方向的表面資料`);
  }

  const cases = {} as Record<'positive' | 'negative', SurfaceCaseResult>;
  for (const caseName of ['positive', 'negative'] as const) {
    const internal = internalCases[caseName];
    const qi_gcpi = internal.q_i * internal.GCpi;
    const surfaceResults: SurfaceForceResult[] = [];
    const grouped = new Map<number, AlongwindLevelResult>();

    for (const surface of selected) {
      const q_external = velocityPressure(
        surface.q_height,
        inp.terrain,
        inp.v10c,
        inp.I,
        kztAtHeight(inp, surface.q_height)
      );
      let p_external: number;
      let pressure: number;
      if (surface.pressure_model === 'net') {
        p_external = q_external * surface.Cp;
        pressure = p_external;
      } else {
        p_external = q_external * G * surface.Cp;
        pressure = p_external - qi_gcpi;
      }
      const force = pressure * surface.area;
      const force_D = force * surface.normal_D;
      const force_L = force * surface.normal_L;
      const force_V = force * surface.normal_V;

      surfaceResults.push({
        name: surface.name,
        z: surface.z,
        q_height: surface.q_height,
        area: surface.area,
        Cp: surface.Cp,
        q_external,
        p_external,
        GCpi_signed: internal.GCpi,
        q_i: internal.q_i,
        pressure,
        force_D,
        force_L,
        force_V,
        normal_D: surface.normal_D,
        normal_L: surface.normal_L,
        normal_V: surface.normal_V,
        pressure_model: surface.pressure_model,
      });

      let level = grouped.get(surface.z);
      if (!level) {
        level = {
          z_top: surface.z,
          z_action: surface.z,
          q_height: 0.0,
          q_height_min: Infinity,
          z_mid: surface.z,
          W_Dz: 0.0,
          W_Dz_mean: 0.0,
          W_L_static: 0.0,
          W_Vz: 0.0,
          area: 0.0,
          area_positive_D: 0.0,
          area_negative_D: 0.0,
          q_z: 0.0,
          p_windward: 0.0,
          p_leeward: 0.0,
          p_net: 0.0,
          Kzt: kztAtHeight(inp, surface.q_height),
        };
        grouped.set(surface.z, level);
      }

      level.W_Dz += force_D;
      const meanForceD =
        surface.pressure_model === 'cp'
          ? q_external * surface.Cp * surface.area * surface.normal_D
          : 0.0;
      level.W_Dz_mean += meanForceD;
      level.W_L_static = (level.W_L_static ?? 0.0) + force_L;
      level.W_Vz = (level.W_Vz ?? 0.0) + force_V;
      const projectedAreaD = surface.area * Math.abs(surface.normal_D);
      if (surface.normal_D > 0.0) {
        level.area_positive_D = (level.area_positive_D ?? 0.0) + projectedAreaD;
      } else if (surface.normal_D < 0.0) {
        level.area_negative_D = (level.area_negative_D ?? 0.0) + projectedAreaD;
      }
      level.q_z = Math.max(level.q_z, q_external);
      level.q_height = Math.max(level.q_height ?? 0.0, surface.q_height);
      level.q_height_min = Math.min(level.q_height_min ?? Infinity, surface.q_height);
    }

    const sortedZ = Array.from(grouped.keys()).sort((a, b) => a - b);
    const levels = sortedZ.map((z) => grouped.get(z)!);
    for (const level of levels) {
      const referenceArea = Math.max(level.area_positive_D ?? 0.0, level.area_negative_D ?? 0.0);
      level.area = referenceArea;
      level.p_net = referenceArea > 0.0 ? level.W_Dz / referenceArea : 0.0;
      level.p_windward = level.p_net;
      level.p_leeward = 0.0;
    }

    cases[caseName] = {
      GCpi: internal.GCpi,
      q_i: internal.q_i,
      surfaces: surfaceResults,
      levels,
      base_shear_D: levels.reduce((s, lv) => s + lv.W_Dz, 0.0),
      base_shear_D_mean: levels.reduce((s, lv) => s + lv.W_Dz_mean, 0.0),
      base_shear_L_static: levels.reduce((s, lv) => s + (lv.W_L_static ?? 0.0), 0.0),
      vertical_force: levels.reduce((s, lv) => s + (lv.W_Vz ?? 0.0), 0.0),
      overturning_moment_D: levels.reduce((s, lv) => s + lv.W_Dz * lv.z_mid, 0.0),
    };
  }

  const governingCase: 'positive' | 'negative' =
    Math.abs(cases.negative.base_shear_D) > Math.abs(cases.positive.base_shear_D)
      ? 'negative'
      : 'positive';
  const governing = cases[governingCase];

  return {
    width,
    depth,
    calculation_method: 'surface',
    cases,
    governing_case: governingCase,
    levels: governing.levels,
    base_shear_D: governing.base_shear_D,
    base_shear_D_mean: governing.base_shear_D_mean,
    base_shear_L_static: governing.base_shear_L_static,
    vertical_force: governing.vertical_force,
    overturning_moment_D: governing.overturning_moment_D,
  };
}

function comparisonMetric(
  surfaceValue: number | null | undefined,
  explanationValue: number | null | undefined
): ComparisonMetric {
  const sVal = surfaceValue ?? null;
  const eVal = explanationValue ?? null;
  if (sVal === null || eVal === null) {
    return {
      surface: sVal,
      explanation: eVal,
      difference: null,
      relative_difference: null,
      consistent: sVal === null && eVal === null,
    };
  }
  const difference = sVal - eVal;
  const denominator = Math.max(Math.abs(eVal), 1e-12);
  return {
    surface: sVal,
    explanation: eVal,
    difference,
    relative_difference: difference / denominator,
    consistent: isClose(sVal, eVal, 1e-9, 1e-6),
  };
}

function generalRoofLoads(
  inp: WindInput,
  q_h: number,
  G: number,
  internalCases: Record<'positive' | 'negative', InternalPressureCase>
): GeneralRoofResult {
  const area = inp.B * inp.L;
  if (inp.roof_type === 'flat') {
    const cp = cpRoofParallel(inp.h, inp.B, inp.L);
    const cases = (['positive', 'negative'] as const).map((caseName) => ({
      internal_case: caseName,
      GCpi_signed: internalCases[caseName].GCpi,
      q_i: q_h,
      force_vertical: (G * cp - internalCases[caseName].GCpi) * q_h * area,
    }));
    const governing = cases.reduce((best, cur) =>
      Math.abs(cur.force_vertical) > Math.abs(best.force_vertical) ? cur : best
    );
    return {
      type: '平屋頂',
      Cp: cp,
      cases,
      governing,
    };
  }

  const cpCandidates = cpRoofPerpendicular(inp.h / inp.L, inp.theta);
  const perpendicularCases: Array<{
    Cp: number;
    internal_case: string;
    GCpi_signed: number;
    q_i: number;
    force_horizontal: number;
    force_vertical: number;
  }> = [];
  for (const cp of cpCandidates) {
    const horizontal =
      0.5 * (cp + 0.7) * q_h * G * area * Math.tan((inp.theta * Math.PI) / 180.0);
    for (const caseName of ['positive', 'negative'] as const) {
      const c = internalCases[caseName];
      perpendicularCases.push({
        Cp: cp,
        internal_case: caseName,
        GCpi_signed: c.GCpi,
        q_i: q_h,
        force_horizontal: horizontal,
        force_vertical: (0.5 * G * (cp - 0.7) - c.GCpi) * q_h * area,
      });
    }
  }
  const cpParallel = cpRoofParallel(inp.h, inp.B, inp.L);
  const parallelCases = (['positive', 'negative'] as const).map((caseName) => {
    const c = internalCases[caseName];
    return {
      Cp: cpParallel,
      internal_case: caseName,
      GCpi_signed: c.GCpi,
      q_i: q_h,
      force_horizontal: 0.0,
      force_vertical: (G * cpParallel - c.GCpi) * q_h * area,
    };
  });

  const governingPerp = perpendicularCases.reduce((best, cur) =>
    Math.hypot(cur.force_horizontal, cur.force_vertical) >
    Math.hypot(best.force_horizontal, best.force_vertical)
      ? cur
      : best
  );
  const governingPar = parallelCases.reduce((best, cur) =>
    Math.abs(cur.force_vertical) > Math.abs(best.force_vertical) ? cur : best
  );

  return {
    type: '斜屋頂',
    theta: inp.theta,
    Cp_perpendicular_candidates: cpCandidates,
    Cp_parallel: cpParallel,
    perpendicular_cases: perpendicularCases,
    parallel_cases: parallelCases,
    governing_perpendicular: governingPerp,
    governing_parallel: governingPar,
  };
}

// =============================================================================
//  橫風向與扭轉向（2.10、2.11 節）
// =============================================================================

function crosswindResonance(lb: number, fa: number, B: number, Vh: number): number {
  const n_star = (fa * B) / Vh;
  const n1 = 0.12 / Math.pow(1.0 + 0.38 * lb * lb, 0.89);
  const n2 = 0.56 / Math.pow(lb, 0.85);
  const beta1 =
    (Math.pow(lb, 4) + 2.3 * lb * lb) /
      (2.4 * Math.pow(lb, 4) - 9.2 * Math.pow(lb, 3) + 18.0 * lb * lb + 9.5 * lb - 0.15) +
    0.12 / lb;
  const beta2 = 0.28 * Math.pow(lb, -0.34);
  const k1 = 0.85;
  const k2 = 0.02;
  const S = lb >= 3.0 ? 2 : 1;

  const term = (kj: number, betaj: number, nj: number): number => {
    const r = n_star / nj;
    const num = 4.0 * kj * (1.0 + 0.6 * betaj) * betaj * r * r;
    const den = Math.PI * (Math.pow(1.0 - r * r, 2) + 4.0 * betaj * betaj * r * r);
    return num / den;
  };

  let SL = term(k1, beta1, n1);
  if (S === 2) {
    SL += term(k2, beta2, n2);
  }
  return (Math.PI * SL) / 4.0;
}

interface CrossTorsionContext {
  base_shear_D: number;
  levels: AlongwindLevelResult[];
  q_h: number;
  directions?: Record<WindDirectionKey, DirectionLoadResult>;
}

function crosswindForce(inp: WindInput, ctx: CrossTorsionContext, fa: number): CrosswindResult {
  const { h, B, L } = inp;
  const aspect = h / Math.sqrt(B * L);
  if (!inp.regular_rectangular) {
    return {
      aspect,
      fa,
      applicable: false,
      method: '非近似規則矩形柱體，式 (2.21)／(2.22) 不適用',
      level_forces: [],
      base_shear_L: null,
    };
  }

  if (aspect < 3.0) {
    const factor = 0.87 * (L / B);
    const levelForces = ctx.levels.map((lv) => ({
      z_top: lv.z_top,
      W_Lz: factor * Math.abs(lv.W_Dz),
    }));
    const wLz =
      levelForces.length > 0
        ? levelForces.reduce((s, lv) => s + lv.W_Lz, 0.0)
        : factor * Math.abs(ctx.base_shear_D);
    return {
      aspect,
      fa,
      applicable: true,
      method: '式 (2.21)（h/√(BL) < 3）',
      factor,
      level_forces: levelForces,
      base_shear_L: wLz,
    };
  }

  const Vh = designWindSpeed(h, inp.terrain, inp.v10c);
  const U = Vh / (fa * Math.sqrt(B * L));
  if (!(aspect >= 3.0 && aspect <= 6.0 && L / B >= 0.2 && L / B <= 5.0 && U <= 10.0)) {
    return {
      aspect,
      fa,
      applicable: false,
      Vh,
      U_nondim: U,
      method: '超出式 (2.22) 適用範圍，須採合理分析或風洞試驗',
      level_forces: [],
      base_shear_L: null,
    };
  }

  const beta = inp.beta;
  const q_h = ctx.q_h;
  const lnTerm = Math.sqrt(2.0 * Math.log(3600.0 * fa));
  const gL = lnTerm + 0.577 / lnTerm;
  const lb = L / B;
  const CL = 0.0082 * Math.pow(lb, 3) - 0.071 * lb * lb + 0.22 * lb;
  const RLR = crosswindResonance(lb, fa, B, Vh);

  let total = 0.0;
  const levelForces: Array<{ z_top: number; W_Lz: number }> = [];
  for (const zone of floorTributaryZones(h, inp.n_levels, inp.story_heights)) {
    const z_top = zone.elevation;
    const A_z = B * zone.tributary_height;
    const w = 3.0 * q_h * CL * A_z * (z_top / h) * gL * Math.sqrt(1.0 + RLR / beta);
    total += w;
    levelForces.push({ z_top, W_Lz: w });
  }

  return {
    aspect,
    fa,
    applicable: true,
    method: '式 (2.22)（3 ≤ h/√(BL) ≤ 6）',
    Vh,
    U_nondim: U,
    gL,
    CL,
    RLR,
    level_forces: levelForces,
    base_shear_L: total,
  };
}

function torsionalResonance(lb: number, U: number, B: number, L: number): number {
  const KTbeta = (uLow: boolean): [number, number] => {
    if (uLow) {
      const KT = (-1.1 * lb + 0.97) / (lb * lb + 0.85 * lb + 3.3) + 0.17;
      const bT = (lb + 3.6) / (lb * lb - 5.1 * lb + 9.1) + 0.14 / lb + 0.14;
      return [KT, bT];
    }
    const KT = (0.077 * lb - 0.16) / (lb * lb - 0.96 * lb + 0.42) + 0.35 / lb + 0.095;
    const bT = (0.44 * lb * lb - 0.0064) / (Math.pow(lb, 4) - 0.26 * lb * lb + 0.1) + 0.2;
    return [KT, bT];
  };

  const RTRat = (u: number, uLow: boolean): number => {
    const [KT, bT] = KTbeta(uLow);
    const L_BL = Math.max(B, L);
    return (
      (0.036 * KT * KT * Math.pow(u, 2 * bT) * L * Math.pow(B * B + L * L, 2)) /
      (L_BL * L_BL * Math.pow(B, 3))
    );
  };

  if (U <= 4.5) return RTRat(U, true);
  if (U >= 6.0) return RTRat(U, false);
  const R45 = RTRat(4.5, true);
  const R6 = RTRat(6.0, false);
  return R45 * Math.exp(3.48 * Math.log(R6 / R45) * Math.log(U / 4.5));
}

function torsionalMoment(inp: WindInput, ctx: CrossTorsionContext, ft: number): TorsionResult {
  const { h, B, L } = inp;
  const aspect = h / Math.sqrt(B * L);
  if (!inp.regular_rectangular) {
    return {
      aspect,
      ft,
      applicable: false,
      method: '非近似規則矩形柱體，式 (2.23)／(2.24) 不適用',
      level_torsion: [],
      base_torsion: null,
    };
  }

  if (aspect < 3.0) {
    const primary = ctx.directions?.primary;
    const orthogonal = ctx.directions?.orthogonal;
    let levelTorsion: TorsionLevelResult[] = [];
    let candidates: Record<string, number>;
    let controllingDirection: string;
    let baseTorsion: number;

    if (primary && orthogonal && primary.levels.length > 0 && orthogonal.levels.length > 0) {
      const primaryByZ = new Map<number, AlongwindLevelResult>();
      for (const lv of primary.levels) {
        primaryByZ.set(Number(lv.z_top.toFixed(9)), lv);
      }
      const orthogonalByZ = new Map<number, AlongwindLevelResult>();
      for (const lv of orthogonal.levels) {
        orthogonalByZ.set(Number(lv.z_top.toFixed(9)), lv);
      }
      const allZ = Array.from(new Set([...primaryByZ.keys(), ...orthogonalByZ.keys()])).sort(
        (a, b) => a - b
      );
      const directionsUsed = new Set<string>();
      for (const zKey of allZ) {
        const pLv = primaryByZ.get(zKey);
        const oLv = orthogonalByZ.get(zKey);
        const pCand = Math.abs(primary.width * (pLv?.W_Dz ?? 0.0));
        const oCand = Math.abs(orthogonal.width * (oLv?.W_Dz ?? 0.0));
        const controllingZ = oCand > pCand ? 'orthogonal' : 'primary';
        directionsUsed.add(controllingZ);
        levelTorsion.push({
          z_top: zKey,
          BW_D_candidates: { primary: pCand, orthogonal: oCand },
          controlling_direction: controllingZ,
          M_Tz: 0.28 * (controllingZ === 'orthogonal' ? oCand : pCand),
        });
      }
      candidates = {
        primary: Math.abs(primary.width * primary.base_shear_D),
        orthogonal: Math.abs(orthogonal.width * orthogonal.base_shear_D),
      };
      controllingDirection =
        directionsUsed.size === 1 ? Array.from(directionsUsed)[0] : 'mixed_by_height';
      baseTorsion = levelTorsion.reduce((s, lv) => s + (lv.M_Tz ?? 0.0), 0.0);
    } else {
      const current = Math.abs(inp.B * ctx.base_shear_D);
      candidates = { current };
      controllingDirection = 'current';
      levelTorsion = [];
      baseTorsion = 0.28 * current;
    }

    return {
      aspect,
      ft,
      applicable: true,
      method: '式 (2.23)（h/√(BL) < 3）',
      BW_D_candidates: candidates,
      level_torsion: levelTorsion,
      controlling_direction: controllingDirection,
      base_torsion: baseTorsion,
    };
  }

  const Vh = designWindSpeed(h, inp.terrain, inp.v10c);
  const U = Vh / (ft * Math.sqrt(B * L));
  if (!(aspect >= 3.0 && aspect <= 6.0 && L / B >= 0.2 && L / B <= 5.0 && U <= 10.0)) {
    return {
      aspect,
      ft,
      applicable: false,
      Vh,
      U_nondim: U,
      method: '超出式 (2.24) 適用範圍，須採合理分析或風洞試驗',
      level_torsion: [],
      base_torsion: null,
    };
  }

  const beta = inp.beta;
  const q_h = ctx.q_h;
  const lnTerm = Math.sqrt(2.0 * Math.log(3600.0 * ft));
  const gT = lnTerm + 0.577 / lnTerm;
  const lb = L / B;
  const CT = Math.pow(0.0066 + 0.015 * lb * lb, 0.78);
  const RTR = torsionalResonance(lb, U, B, L);

  let total = 0.0;
  const levelTorsion: TorsionLevelResult[] = [];
  for (const zone of floorTributaryZones(h, inp.n_levels, inp.story_heights)) {
    const z_top = zone.elevation;
    const A_z = B * zone.tributary_height;
    const m = 1.8 * q_h * CT * A_z * B * (z_top / h) * gT * Math.sqrt(1.0 + RTR / beta);
    total += m;
    levelTorsion.push({ z_top, M_Tz: m });
  }

  return {
    aspect,
    ft,
    applicable: true,
    method: '式 (2.24)（3 ≤ h/√(BL) ≤ 6）',
    Vh,
    U_nondim: U,
    gT,
    CT,
    RTR,
    level_torsion: levelTorsion,
    base_torsion: total,
  };
}

function checkApplicability(inp: WindInput, result: GeneralWindResult): void {
  const { h, B, L } = inp;
  const aspect = h / Math.sqrt(B * L);
  const lb = L / B;
  if (!(lb >= 0.2 && lb <= 5.0)) {
    result.warnings.push(
      `L/B = ${lb.toFixed(2)} 超出 0.2~5 之適用範圍，橫風向/扭轉向公式僅供參考。`
    );
  }
  if (aspect > 6.0) {
    result.warnings.push(
      `h/√(BL) = ${aspect.toFixed(2)} > 6，式 2.22／2.24 不適用，須採合理分析，必要時進行風洞試驗。`
    );
  }
  if (aspect >= 4.0) {
    const Vh = designWindSpeed(h, inp.terrain, inp.v10c);
    if (Vh / (result.fa * Math.sqrt(B * L)) > 8.3) {
      result.warnings.push(
        '滿足 h/√(BL)≥4 且 Vh/(fa√(BL))>8.3，應檢核渦散共振與空氣動力不穩定，必要時進行風洞試驗。'
      );
    }
  }
  if (
    h >= 122.0 &&
    (inp.fn === null ||
      inp.fa === null ||
      inp.ft === null ||
      inp.fn_orth === null ||
      inp.fa_orth === null ||
      inp.ft_orth === null)
  ) {
    result.warnings.push(
      'h ≥ 122 m，不得直接採 22.86/h 經驗頻率；應輸入動力分析所得兩正交方向之 fn、fa、ft。'
    );
  }
  if (!inp.regular_rectangular) {
    result.warnings.push('建築物非近似規則矩形柱體，式 2.21~2.24 不適用。');
  }
  if (
    result.calculation_method === 'simplified' &&
    (!inp.rigid_diaphragm || !inp.opposing_areas_similar)
  ) {
    result.warnings.push(
      '剛性樓版或相對受風面面積相近條件未滿足，不得直接使用 2.2 節解說公式；應逐表面依式 2.1／2.2 計算。'
    );
  }
}

// =============================================================================
//  主計算函數：一般法（2.1~2.12 節）
// =============================================================================

export function computeWindLoads(inp: WindInput): GeneralWindResult {
  if (!(inp.terrain in TERRAIN_PARAMS)) {
    throw new Error("terrain 必須為 'A'、'B' 或 'C'");
  }
  if (!(inp.enclosure in INTERNAL_PRESSURE_COEFF)) {
    throw new Error("enclosure 必須為 'open'、'partial' 或 'enclosed'");
  }
  if (inp.roof_type !== 'flat' && inp.roof_type !== 'gable') {
    throw new Error("roof_type 必須為 'flat' 或 'gable'");
  }
  if (
    inp.calculation_mode !== 'auto' &&
    inp.calculation_mode !== 'simplified' &&
    inp.calculation_mode !== 'surface'
  ) {
    throw new Error("calculation_mode 必須為 'auto'、'simplified' 或 'surface'");
  }
  if (Math.min(inp.v10c, inp.I, inp.h, inp.B, inp.L, inp.beta) <= 0.0) {
    throw new Error('V10(C)、I、h、B、L 與阻尼比 beta 必須大於 0');
  }
  if (inp.n_levels < 1) {
    throw new Error('n_levels 必須至少為 1');
  }
  floorTributaryZones(inp.h, inp.n_levels, inp.story_heights);
  if (inp.theta < 0.0) {
    throw new Error('屋頂坡度 theta 不得小於 0');
  }
  for (const [name, val] of [
    ['fn', inp.fn],
    ['fa', inp.fa],
    ['ft', inp.ft],
    ['fn_orth', inp.fn_orth],
    ['fa_orth', inp.fa_orth],
    ['ft_orth', inp.ft_orth],
  ] as const) {
    if (val !== null && val <= 0.0) {
      throw new Error(`${name} 必須大於 0`);
    }
  }
  validateSurfaces(inp, inp.surfaces);

  const warnings: string[] = [];
  const notes: string[] = [];

  const fn = inp.fn ?? estimateNaturalFrequency(inp.h);
  const fa = inp.fa ?? estimateNaturalFrequency(inp.h);
  const ft = inp.ft ?? 1.3 * fn;
  const fn_orth = inp.fn_orth ?? estimateNaturalFrequency(inp.h);
  const fa_orth = inp.fa_orth ?? estimateNaturalFrequency(inp.h);
  const ft_orth = inp.ft_orth ?? 1.3 * fn_orth;
  const is_flexible = fn < 1.0;
  const is_flexible_orth = fn_orth < 1.0;

  // 同時計算 2.7 節普通建築物 G（式 2.9）與柔性建築物 Gf（式 2.13），供雙向設計選用與核對
  const gust_rigid = gustFactorRigid(inp.h, inp.B, inp.terrain);
  const gust_rigid_orth = gustFactorRigid(inp.h, inp.L, inp.terrain);
  const gust_flexible = gustFactorFlexible(inp.h, inp.B, inp.L, inp.terrain, fn, inp.v10c, inp.beta);
  const gust_flexible_orth = gustFactorFlexible(
    inp.h,
    inp.L,
    inp.B,
    inp.terrain,
    fn_orth,
    inp.v10c,
    inp.beta
  );

  const gust: GustRigidResult | GustFlexibleResult = is_flexible ? gust_flexible : gust_rigid;
  const G = is_flexible ? gust_flexible.Gf : gust_rigid.G;
  const G_type = is_flexible ? 'Gf（柔性建築物，式 2.13）' : 'G（普通建築物，式 2.9）';

  const gust_orth: GustRigidResult | GustFlexibleResult = is_flexible_orth
    ? gust_flexible_orth
    : gust_rigid_orth;
  const G_orth = is_flexible_orth ? gust_flexible_orth.Gf : gust_rigid_orth.G;
  const G_type_orth = is_flexible_orth ? 'Gf（柔性建築物，式 2.13）' : 'G（普通建築物，式 2.9）';

  const GCpi_base = INTERNAL_PRESSURE_COEFF[inp.enclosure];
  const Ri =
    inp.enclosure === 'partial'
      ? internalPressureReduction(inp.internal_volume, inp.total_opening_area)
      : 1.0;
  const GCpi = GCpi_base * Ri;

  const Kzt_h = kztAtHeight(inp, inp.h);
  const topo_applied = topographyQualifies(inp);
  let topo: TopoComponents | undefined;
  if (topo_applied && inp.topo_feature) {
    topo = {
      ...topographicComponents(
        inp.topo_H,
        inp.topo_Lh,
        inp.topo_x,
        inp.h,
        inp.terrain,
        inp.topo_feature
      ),
      feature: inp.topo_feature,
    };
  }

  const q_h = velocityPressure(inp.h, inp.terrain, inp.v10c, inp.I, Kzt_h);

  const q_i_negative = q_h;
  const positiveHeight =
    inp.enclosure === 'partial' && inp.positive_opening_height > 0.0
      ? inp.positive_opening_height
      : inp.h;
  const q_i_positive = velocityPressure(
    positiveHeight,
    inp.terrain,
    inp.v10c,
    inp.I,
    kztAtHeight(inp, positiveHeight)
  );
  const internal_pressure_cases: Record<'positive' | 'negative', InternalPressureCase> = {
    positive: { GCpi, q_i: q_i_positive },
    negative: { GCpi: -GCpi, q_i: q_i_negative },
  };
  if (positiveHeight > inp.h) {
    warnings.push(
      `正內壓最高開口高度 zh0=${positiveHeight.toFixed(2)} m 高於建築高度 h=${inp.h.toFixed(2)} m，請確認輸入。`
    );
  }

  // ---- 開放式建築物／獨立結構物：式 (2.4) ----
  if (inp.enclosure === 'open') {
    const G_open = gust_rigid.G;
    const z_ac = inp.open_zAc;
    let force = 0.0;
    let q_ac = 0.0;
    if (inp.open_Cf <= 0.0 || inp.open_Ac <= 0.0 || z_ac <= 0.0) {
      warnings.push(
        '開放式建築物須依表 2.9~2.16 輸入 Cf、特徵面積 Ac 及其形心高度 zAc；目前未計算設計風力。'
      );
    } else {
      q_ac = velocityPressure(z_ac, inp.terrain, inp.v10c, inp.I, kztAtHeight(inp, z_ac));
      force = q_ac * G_open * inp.open_Cf * inp.open_Ac;
    }

    const openResult: GeneralWindResult = {
      method: 'general',
      input: inp,
      warnings,
      notes,
      applicable: true,
      fn,
      fa,
      ft,
      fn_orth,
      fa_orth,
      ft_orth,
      is_flexible,
      is_flexible_orth,
      gust: gust_rigid,
      gust_orth: gust_rigid_orth,
      gust_rigid,
      gust_rigid_orth,
      gust_flexible,
      gust_flexible_orth,
      G_type: 'G（開放式依表 2.1 採式 2.9）',
      G_type_orth: 'G（開放式依表 2.1 採式 2.9）',
      G: G_open,
      G_orth: gust_rigid_orth.G,
      GCpi_base,
      Ri,
      GCpi,
      Kzt_h,
      topo_applied,
      topo,
      q_h,
      internal_pressure_cases,
      open_structure: true,
      open_force: {
        q_zAc: q_ac,
        G: G_open,
        Cf: inp.open_Cf,
        Ac: inp.open_Ac,
        zAc: z_ac,
        F: force,
      },
      levels: [],
      base_shear_D: force,
      base_shear_D_mean: G_open > 0.0 ? force / G_open : force,
      overturning_moment_D: force * Math.max(z_ac, 0.0),
      crosswind: {
        applicable: false,
        base_shear_L: null,
        level_forces: [],
        method: '開放式建築物須依其幾何採合理方法另行決定橫風向風力',
      },
      torsion: {
        applicable: false,
        base_torsion: null,
        level_torsion: [],
        method: '開放式建築物須依其幾何採合理方法另行決定扭矩',
      },
      load_combinations: {
        required: true,
        note: '應將各來風方向之順風、橫風及扭轉結構效應依 2.12 節組合。',
      },
    };
    openResult.warnings.push(...topographicWarnings(inp));
    checkApplicability(inp, openResult);
    openResult.applicable = openResult.warnings.length === 0;
    return openResult;
  }

  // ---- 一般法之 2.2 節解說公式 / 逐表面法路徑 ----
  const simplified_eligible = inp.rigid_diaphragm && inp.opposing_areas_similar;
  let calculation_method: 'simplified' | 'surface';
  if (inp.calculation_mode === 'auto') {
    calculation_method = simplified_eligible ? 'simplified' : 'surface';
  } else if (inp.calculation_mode === 'simplified' && !simplified_eligible) {
    calculation_method = 'surface';
    notes.push(
      '指定 2.2 節解說公式，但剛性樓版／相對面積條件未滿足；已自動改採式 (2.1)/(2.2) 逐表面計算。'
    );
  } else {
    calculation_method = inp.calculation_mode;
  }

  let primary: DirectionLoadResult;
  let orthogonal: DirectionLoadResult;
  let surface_input_source: 'generated_rectangular_walls' | 'user' | undefined;
  let surface_load_cases:
    | Record<WindDirectionKey, Record<'positive' | 'negative', SurfaceCaseResult>>
    | undefined;
  let analysis_note: string | undefined;

  if (calculation_method === 'surface') {
    let surfaces = [...inp.surfaces];
    if (surfaces.length === 0) {
      surfaces = [
        ...defaultWallSurfaces(inp, 'primary', inp.B, inp.L),
        ...defaultWallSurfaces(inp, 'orthogonal', inp.L, inp.B),
      ];
      surface_input_source = 'generated_rectangular_walls';
      notes.push(
        '逐表面模式未輸入自訂表面，已依 B、L 與分層數建立矩形牆面；屋頂仍另依表 2.5 計算。'
      );
      if (!inp.regular_rectangular || !inp.opposing_areas_similar) {
        notes.push(
          '目前逐表面面積係由 B、L 的矩形外框推定；若實際斷面或相對表面面積不同，請輸入 primary、orthogonal 兩方向的實際逐表面資料，以取代幾何推定值。'
        );
      }
    } else {
      surface_input_source = 'user';
      const directionsPresent = new Set(surfaces.map((s) => s.direction));
      if (!directionsPresent.has('primary') || !directionsPresent.has('orthogonal')) {
        throw new Error('逐表面模式須同時提供 primary 與 orthogonal 兩個正交來風方向的表面資料。');
      }
    }
    primary = surfaceWallLoads(
      inp,
      G,
      inp.B,
      inp.L,
      'primary',
      surfaces,
      internal_pressure_cases
    );
    orthogonal = surfaceWallLoads(
      inp,
      G_orth,
      inp.L,
      inp.B,
      'orthogonal',
      surfaces,
      internal_pressure_cases
    );
    surface_load_cases = {
      primary: primary.cases!,
      orthogonal: orthogonal.cases!,
    };
    analysis_note =
      '逐表面壓力與三向表面合力均已保留；非剛性樓版時，應將各表面力施加至實際結構模型，不可僅以樓層集中力取代。';
  } else {
    primary = alongwindWallLoads(inp, G, inp.B, inp.L, internal_pressure_cases);
    orthogonal = alongwindWallLoads(inp, G_orth, inp.L, inp.B, internal_pressure_cases);
  }

  const directions: Record<WindDirectionKey, DirectionLoadResult> = {
    primary,
    orthogonal,
  };

  // ---- 雙路徑一致性檢核 ----
  const explanationPrimary =
    calculation_method === 'simplified'
      ? primary
      : alongwindWallLoads(inp, G, inp.B, inp.L, internal_pressure_cases);
  const explanationOrthogonal =
    calculation_method === 'simplified'
      ? orthogonal
      : alongwindWallLoads(inp, G_orth, inp.L, inp.B, internal_pressure_cases);

  let comparisonSurfacePrimary: DirectionLoadResult;
  let comparisonSurfaceOrthogonal: DirectionLoadResult;
  if (calculation_method === 'surface') {
    comparisonSurfacePrimary = primary;
    comparisonSurfaceOrthogonal = orthogonal;
  } else {
    const compSurfaces = [
      ...defaultWallSurfaces(inp, 'primary', inp.B, inp.L),
      ...defaultWallSurfaces(inp, 'orthogonal', inp.L, inp.B),
    ];
    comparisonSurfacePrimary = surfaceWallLoads(
      inp,
      G,
      inp.B,
      inp.L,
      'primary',
      compSurfaces,
      internal_pressure_cases
    );
    comparisonSurfaceOrthogonal = surfaceWallLoads(
      inp,
      G_orth,
      inp.L,
      inp.B,
      'orthogonal',
      compSurfaces,
      internal_pressure_cases
    );
  }

  let surface_pressure_cases:
    | Record<'positive' | 'negative', SurfacePressureRangeLevel[]>
    | undefined;
  if (calculation_method === 'simplified') {
    const qi_gcpi_pos =
      internal_pressure_cases.positive.q_i * internal_pressure_cases.positive.GCpi;
    const qi_gcpi_neg =
      internal_pressure_cases.negative.q_i * internal_pressure_cases.negative.GCpi;
    surface_pressure_cases = {
      positive: primary.levels.map((lv) => ({
        z_top: lv.z_top,
        p_windward: lv.p_windward_pos ?? lv.p_windward,
        p_leeward: lv.p_leeward_pos ?? lv.p_leeward,
        p_side: q_h * G * cpSideWall() - qi_gcpi_pos,
      })),
      negative: primary.levels.map((lv) => ({
        z_top: lv.z_top,
        p_windward: lv.p_windward_neg ?? lv.p_windward,
        p_leeward: lv.p_leeward_neg ?? lv.p_leeward,
        p_side: q_h * G * cpSideWall() - qi_gcpi_neg,
      })),
    };
  }

  const roof = generalRoofLoads(inp, q_h, G, internal_pressure_cases);

  let parapet: GeneralWindResult['parapet'];
  if (inp.parapet_height > 0) {
    const z_p = inp.h + inp.parapet_height;
    const q_p = velocityPressure(z_p, inp.terrain, inp.v10c, inp.I, kztAtHeight(inp, z_p));
    const area_p = inp.B * inp.parapet_height;
    parapet = {
      q_p,
      p_windward: q_p * 1.8,
      p_leeward: q_p * -1.1,
      A_p: area_p,
      F_net: 2.9 * q_p * area_p,
    };
  }

  const primaryCtx: CrossTorsionContext = {
    base_shear_D: primary.base_shear_D,
    levels: primary.levels,
    q_h,
    directions,
  };
  const orthInp: WindInput = { ...inp, B: inp.L, L: inp.B };
  const orthCtx: CrossTorsionContext = {
    base_shear_D: orthogonal.base_shear_D,
    levels: orthogonal.levels,
    q_h,
    directions,
  };

  const crosswind = crosswindForce(inp, primaryCtx, fa);
  const torsion = torsionalMoment(inp, primaryCtx, ft);
  const crosswind_orthogonal = crosswindForce(orthInp, orthCtx, fa_orth);
  const torsion_orthogonal = torsionalMoment(orthInp, orthCtx, ft_orth);

  const explanationDirs = { primary: explanationPrimary, orthogonal: explanationOrthogonal };
  const surfaceDirs = { primary: comparisonSurfacePrimary, orthogonal: comparisonSurfaceOrthogonal };
  const explanationCross = crosswindForce(
    inp,
    { base_shear_D: explanationPrimary.base_shear_D, levels: explanationPrimary.levels, q_h, directions: explanationDirs },
    fa
  );
  const explanationCrossOrth = crosswindForce(
    orthInp,
    { base_shear_D: explanationOrthogonal.base_shear_D, levels: explanationOrthogonal.levels, q_h, directions: explanationDirs },
    fa_orth
  );
  const surfaceCross = crosswindForce(
    inp,
    { base_shear_D: comparisonSurfacePrimary.base_shear_D, levels: comparisonSurfacePrimary.levels, q_h, directions: surfaceDirs },
    fa
  );
  const surfaceCrossOrth = crosswindForce(
    orthInp,
    { base_shear_D: comparisonSurfaceOrthogonal.base_shear_D, levels: comparisonSurfaceOrthogonal.levels, q_h, directions: surfaceDirs },
    fa_orth
  );
  const explanationTorsion = torsionalMoment(
    inp,
    { base_shear_D: explanationPrimary.base_shear_D, levels: explanationPrimary.levels, q_h, directions: explanationDirs },
    ft
  );
  const surfaceTorsion = torsionalMoment(
    inp,
    { base_shear_D: comparisonSurfacePrimary.base_shear_D, levels: comparisonSurfacePrimary.levels, q_h, directions: surfaceDirs },
    ft
  );
  const explanationTorsionOrth = torsionalMoment(
    orthInp,
    { base_shear_D: explanationOrthogonal.base_shear_D, levels: explanationOrthogonal.levels, q_h, directions: explanationDirs },
    ft_orth
  );
  const surfaceTorsionOrth = torsionalMoment(
    orthInp,
    { base_shear_D: comparisonSurfaceOrthogonal.base_shear_D, levels: comparisonSurfaceOrthogonal.levels, q_h, directions: surfaceDirs },
    ft_orth
  );

  const metrics = {
    alongwind_primary: comparisonMetric(
      comparisonSurfacePrimary.base_shear_D,
      explanationPrimary.base_shear_D
    ),
    alongwind_orthogonal: comparisonMetric(
      comparisonSurfaceOrthogonal.base_shear_D,
      explanationOrthogonal.base_shear_D
    ),
    crosswind_primary: comparisonMetric(surfaceCross.base_shear_L, explanationCross.base_shear_L),
    crosswind_orthogonal: comparisonMetric(
      surfaceCrossOrth.base_shear_L,
      explanationCrossOrth.base_shear_L
    ),
    torsion_primary: comparisonMetric(
      surfaceTorsion.base_torsion,
      explanationTorsion.base_torsion
    ),
    torsion_orthogonal: comparisonMetric(
      surfaceTorsionOrth.base_torsion,
      explanationTorsionOrth.base_torsion
    ),
  };

  const load_combinations: GeneralWindResult['load_combinations'] = {
    required: true,
    exact_effect_formula: 'W = WD_bar + sqrt((WD_hat-WD_bar)^2 + (WL_hat+WT_hat)^2)',
    linearized_effect_formula:
      'W = WD_hat*[1/(1.128G)+0.7*(1.128G-1)/(1.128G)] + 0.7*(WL_hat+WT_hat)',
    primary: {
      WD_hat: primary.base_shear_D,
      WD_bar: primary.base_shear_D_mean,
      WL_hat: crosswind.base_shear_L,
      WT_hat: torsion.base_torsion,
    },
    orthogonal: {
      WD_hat: orthogonal.base_shear_D,
      WD_bar: orthogonal.base_shear_D_mean,
      WL_hat: crosswind_orthogonal.base_shear_L,
      WT_hat: torsion_orthogonal.base_torsion,
    },
    note: '請在結構分析中分別建立兩正交來風方向之 WD、WL、WT 載重案例，再對同一結構效應套用 2.12 節 SRSS；不同量綱之底剪與扭矩不得直接相加。',
  };

  if (calculation_method === 'surface' && surface_load_cases) {
    load_combinations.surface_internal_cases = {
      primary: {
        positive: {
          WD_hat: surface_load_cases.primary.positive.base_shear_D,
          WD_bar: surface_load_cases.primary.positive.base_shear_D_mean,
          WL_static: surface_load_cases.primary.positive.base_shear_L_static,
          WV: surface_load_cases.primary.positive.vertical_force,
        },
        negative: {
          WD_hat: surface_load_cases.primary.negative.base_shear_D,
          WD_bar: surface_load_cases.primary.negative.base_shear_D_mean,
          WL_static: surface_load_cases.primary.negative.base_shear_L_static,
          WV: surface_load_cases.primary.negative.vertical_force,
        },
      },
      orthogonal: {
        positive: {
          WD_hat: surface_load_cases.orthogonal.positive.base_shear_D,
          WD_bar: surface_load_cases.orthogonal.positive.base_shear_D_mean,
          WL_static: surface_load_cases.orthogonal.positive.base_shear_L_static,
          WV: surface_load_cases.orthogonal.positive.vertical_force,
        },
        negative: {
          WD_hat: surface_load_cases.orthogonal.negative.base_shear_D,
          WD_bar: surface_load_cases.orthogonal.negative.base_shear_D_mean,
          WL_static: surface_load_cases.orthogonal.negative.base_shear_L_static,
          WV: surface_load_cases.orthogonal.negative.vertical_force,
        },
      },
    };
    load_combinations.note +=
      ' 逐表面法須分別保留正、負內壓案例，不得在不同表面間任意拼接包絡值。';
  }

  const result: GeneralWindResult = {
    method: 'general',
    input: inp,
    warnings,
    notes,
    applicable: true,
    fn,
    fa,
    ft,
    fn_orth,
    fa_orth,
    ft_orth,
    is_flexible,
    is_flexible_orth,
    gust,
    gust_orth,
    gust_rigid,
    gust_rigid_orth,
    gust_flexible,
    gust_flexible_orth,
    G_type,
    G_type_orth,
    G,
    G_orth,
    GCpi_base,
    Ri,
    GCpi,
    Kzt_h,
    topo_applied,
    topo,
    q_h,
    internal_pressure_cases,
    open_structure: false,
    calculation_method,
    simplified_eligible,
    surface_input_source,
    surface_load_cases,
    surface_pressure_cases,
    analysis_note,
    directions,
    cp_windward: primary.cp_windward ?? cpWindwardWall(),
    cp_leeward: primary.cp_leeward ?? cpLeewardWall(inp.L, inp.B),
    levels: primary.levels,
    base_shear_D: primary.base_shear_D,
    base_shear_D_mean: primary.base_shear_D_mean,
    overturning_moment_D: primary.overturning_moment_D,
    roof,
    parapet,
    crosswind,
    torsion,
    crosswind_orthogonal,
    torsion_orthogonal,
    route_comparison: {
      reference_applicable: simplified_eligible,
      surface_source: surface_input_source ?? 'generated_for_check',
      metrics,
      all_consistent: Object.values(metrics).every((m) => m.consistent),
      note: '剛性樓版且相對迎、背風面面積相近時，逐表面合力應與 2.2 節解說公式一致；條件不成立時，兩者不要求相同，應以式 (2.1)/(2.2) 逐表面結果為準。',
    },
    component_applicability: {
      alongwind: true,
      crosswind_primary: Boolean(crosswind.applicable),
      torsion_primary: Boolean(torsion.applicable),
      crosswind_orthogonal: Boolean(crosswind_orthogonal.applicable),
      torsion_orthogonal: Boolean(torsion_orthogonal.applicable),
    },
    load_combinations,
  };

  result.warnings.push(...topographicWarnings(inp));
  checkApplicability(inp, result);
  result.applicable = result.warnings.length === 0;
  return result;
}

// =============================================================================
//  主計算函數：低矮建築物簡化法（2.13 節，式 2.25~2.30）
// =============================================================================

export function computeLowRise(inp: LowRiseInput): LowRiseWindResult {
  if (!(inp.terrain in TERRAIN_PARAMS)) {
    throw new Error("terrain 必須為 'A'、'B' 或 'C'");
  }
  if (inp.roof_type !== 'flat' && inp.roof_type !== 'gable') {
    throw new Error("roof_type 必須為 'flat' 或 'gable'");
  }
  if (Math.min(inp.v10c, inp.I, inp.h, inp.B, inp.L) <= 0.0) {
    throw new Error('V10(C)、I、h、B 與 L 必須大於 0');
  }
  if (inp.n_levels < 1) {
    throw new Error('n_levels 必須至少為 1');
  }
  floorTributaryZones(inp.h, inp.n_levels, inp.story_heights);
  if (inp.theta < 0.0) {
    throw new Error('屋頂坡度 theta 不得小於 0');
  }

  const warnings: string[] = [];
  const lam = lambdaLowRise(inp.h, inp.terrain);
  const IV2 = Math.pow(inp.I * inp.v10c, 2);

  const Kzt_h = kztAtHeight(inp, inp.h);
  const topo_applied = topographyQualifies(inp);
  let topo: TopoComponents | undefined;
  if (topo_applied && inp.topo_feature) {
    topo = {
      ...topographicComponents(
        inp.topo_H,
        inp.topo_Lh,
        inp.topo_x,
        inp.h,
        inp.terrain,
        inp.topo_feature
      ),
      feature: inp.topo_feature,
    };
  }

  const aspect = inp.h / Math.sqrt(inp.B * inp.L);
  const lb = inp.L / inp.B;
  if (inp.h >= 18.0) {
    warnings.push(`h = ${inp.h} m ≥ 18 m，不符低矮建築物適用條件。`);
  }
  if (aspect >= 3.0) {
    warnings.push(`h/√(BL) = ${aspect.toFixed(2)} ≥ 3，不符低矮建築物適用條件。`);
  }
  if (!(lb >= 0.2 && lb <= 5.0)) {
    warnings.push(`L/B = ${lb.toFixed(2)} 超出 0.2~5 之適用範圍。`);
  }
  if (inp.enclosure !== 'enclosed' && inp.enclosure !== 'partial') {
    warnings.push('低矮建築簡化法僅適用封閉式或部分封閉式建築物。');
  }
  if (!inp.regular_rectangular) {
    warnings.push('低矮建築簡化法要求近似矩形斷面。');
  }
  if (!inp.rigid_diaphragm) {
    warnings.push('低矮建築簡化法要求剛性樓版。');
  }
  if (!inp.opposing_areas_similar) {
    warnings.push('低矮建築簡化法要求相對迎、背風面面積相近。');
  }
  if (inp.roof_type === 'gable' && inp.theta > 50.0) {
    warnings.push(
      `斜屋頂坡度 θ = ${inp.theta.toFixed(1)}° > 50°，超出表 2.24 適用範圍（0°～50°），須改採一般法依表 2.5 計算。`
    );
  }
  warnings.push(...topographicWarnings(inp));

  const levels: LowRiseLevelResult[] = [];
  let totalShear = 0.0;
  let totalMoment = 0.0;
  for (const zone of floorTributaryZones(inp.h, inp.n_levels, inp.story_heights)) {
    const z_top = zone.elevation;
    const z_mid = z_top;
    const tributary_height = zone.tributary_height;
    const A_z = inp.B * tributary_height;
    const S_Dz = 1.49 * IV2 * lam * Kzt_h * A_z;
    totalShear += S_Dz;
    totalMoment += S_Dz * z_mid;
    levels.push({
      z_bot: zone.lower_boundary,
      z_top,
      z_mid,
      z_tributary_top: zone.upper_boundary,
      tributary_height,
      A_z,
      S_Dz,
    });
  }

  const forcePerWidth = inp.B > 0.0 ? totalShear / inp.B : 0.0;
  const orthogonalShear = forcePerWidth * inp.L;
  const orthogonalLevels: LowRiseLevelResult[] = levels.map((lv) => ({
    z_bot: lv.z_bot,
    z_top: lv.z_top,
    z_mid: lv.z_mid,
    z_tributary_top: lv.z_tributary_top,
    tributary_height: lv.tributary_height,
    A_z: lv.tributary_height * inp.L,
    S_Dz: (lv.S_Dz / inp.B) * inp.L,
  }));

  const orthogonalMoment = orthogonalLevels.reduce((s, lv) => s + lv.S_Dz * lv.z_mid, 0.0);

  let roof: LowRiseRoofResult;
  if (inp.roof_type === 'flat') {
    roof = {
      type: '平屋頂',
      S_RP_uplift: 1.41 * IV2 * lam * Kzt_h * inp.B * inp.L,
    };
  } else {
    const Cpc1 = cpcStar(inp.theta, 'perp_h');
    const Cpc2 = cpcStar(inp.theta, 'perp_v');
    const Cpc3 = cpcStar(inp.theta, 'parallel');
    const BL = inp.B * inp.L;
    roof = {
      type: '斜屋頂',
      theta: inp.theta,
      Cpc1,
      Cpc2,
      Cpc3,
      S_R_perp_h: IV2 * lam * Cpc1 * Kzt_h * BL,
      S_R_perp_v: IV2 * lam * Cpc2 * Kzt_h * BL,
      S_R_par_v: IV2 * lam * Cpc3 * Kzt_h * BL,
    };
  }

  let parapet: LowRiseWindResult['parapet'];
  if (inp.parapet_height > 0) {
    const A_p = inp.B * inp.parapet_height;
    const A_p_orth = inp.L * inp.parapet_height;
    const h_p = inp.h + inp.parapet_height;
    const Kzt_hp = kztAtHeight(inp, h_p);
    parapet = {
      A_p,
      h_p,
      Kzt_hp,
      S_pL: 1.54 * IV2 * lam * Kzt_hp * A_p,
      A_p_orth,
      S_pL_orth: 1.54 * IV2 * lam * Kzt_hp * A_p_orth,
    };
  }

  const factorL = 0.6 * lb + 0.05;
  const crosswind: CrosswindResult = {
    factor: factorL,
    base_shear_L: factorL * totalShear,
    level_forces: levels.map((lv) => ({
      z_top: lv.z_top,
      W_Lz: factorL * lv.S_Dz,
    })),
    method: '式 (2.29)',
    applicable: true,
  };

  const factorLOrth = 0.6 * (inp.B / inp.L) + 0.05;
  const crosswind_orthogonal: CrosswindResult = {
    factor: factorLOrth,
    base_shear_L: factorLOrth * orthogonalShear,
    level_forces: orthogonalLevels.map((lv) => ({
      z_top: lv.z_top,
      W_Lz: factorLOrth * lv.S_Dz,
    })),
    method: '式 (2.29)，正交來風',
    applicable: true,
  };

  const levelTorsion: TorsionLevelResult[] = [];
  const directionsUsed = new Set<string>();
  for (let i = 0; i < levels.length; i++) {
    const pCand = inp.B * levels[i].S_Dz;
    const oCand = inp.L * orthogonalLevels[i].S_Dz;
    const controllingZ = oCand > pCand ? 'orthogonal' : 'primary';
    directionsUsed.add(controllingZ);
    levelTorsion.push({
      z_top: levels[i].z_top,
      BS_D_candidates: { primary: pCand, orthogonal: oCand },
      controlling_direction: controllingZ,
      S_Tz: 0.21 * (controllingZ === 'orthogonal' ? oCand : pCand),
    });
  }
  const controllingDirection =
    directionsUsed.size === 1 ? Array.from(directionsUsed)[0] : 'mixed_by_height';
  const torsionValue = levelTorsion.reduce((s, lv) => s + (lv.S_Tz ?? 0.0), 0.0);

  const torsion: TorsionResult = {
    base_torsion: torsionValue,
    BS_D_candidates: {
      primary: inp.B * totalShear,
      orthogonal: inp.L * orthogonalShear,
    },
    level_torsion: levelTorsion,
    controlling_direction: controllingDirection,
    method: '式 (2.30)',
    applicable: true,
  };

  return {
    method: 'low_rise',
    input: inp,
    warnings,
    applicable: warnings.length === 0,
    lambda: lam,
    IV2,
    Kzt_h,
    topo_applied,
    topo,
    levels,
    base_shear_D: totalShear,
    overturning_moment_D: totalMoment,
    directions: {
      primary: {
        width: inp.B,
        depth: inp.L,
        base_shear_D: totalShear,
        overturning_moment_D: totalMoment,
        levels,
      },
      orthogonal: {
        width: inp.L,
        depth: inp.B,
        base_shear_D: orthogonalShear,
        overturning_moment_D: orthogonalMoment,
        levels: orthogonalLevels,
      },
    },
    roof,
    parapet,
    crosswind,
    crosswind_orthogonal,
    torsion,
    torsion_orthogonal: { ...torsion },
    load_combinations: {
      required: true,
      exact_effect_formula: 'W = WD_bar + sqrt((WD_hat-WD_bar)^2 + (WL_hat+WT_hat)^2)',
      linearized_effect_formula:
        'W = WD_hat*[1/(1.128G)+0.7*(1.128G-1)/(1.128G)] + 0.7*(WL_hat+WT_hat)',
      primary: {
        WD_hat: totalShear,
        WL_hat: crosswind.base_shear_L,
        WT_hat: torsionValue,
      },
      orthogonal: {
        WD_hat: orthogonalShear,
        WL_hat: crosswind_orthogonal.base_shear_L,
        WT_hat: torsionValue,
      },
      note: '請將兩正交來風方向之 SD、SL、ST 分別建立載重案例，依 2.12 節組合相同量綱的結構效應，並依第 4.2 節檢核層間變位角。',
    },
  };
}

/**
 * 2.2 節與 2.13 節低矮建築物簡化法必要適用條件即時檢核
 */
export function evaluateLowRiseEligibility(form: WindFormState): LowRiseEligibilityResult {
  const reasons: string[] = [];

  let effectiveHeight: number | null = form.h;
  if (form.storyHeightMode === 'custom') {
    try {
      const heights = parseStoryHeightText(form.storyHeightsText);
      effectiveHeight = heights.reduce((s, v) => s + v, 0);
    } catch {
      effectiveHeight = null;
      reasons.push('自訂各層樓高格式有誤，無法檢核高度條件');
    }
  }

  if (effectiveHeight !== null) {
    if (!Number.isFinite(effectiveHeight) || effectiveHeight <= 0) {
      reasons.push('建築物高度 h 須大於 0 m');
    } else if (effectiveHeight >= 18.0) {
      reasons.push(`高度 h = ${Number(effectiveHeight.toFixed(2))} m ≥ 18 m（須 < 18 m）`);
    }
  }

  let aspect: number | null = null;
  let lb: number | null = null;
  if (!Number.isFinite(form.B) || form.B <= 0 || !Number.isFinite(form.L) || form.L <= 0) {
    reasons.push('迎風面寬度 B 與深度 L 須大於 0 m');
  } else {
    lb = form.L / form.B;
    if (lb < 0.2 || lb > 5.0) {
      reasons.push(`深寬比 L/B = ${lb.toFixed(2)} 超出 0.2～5 範圍`);
    }
    if (effectiveHeight !== null && effectiveHeight > 0) {
      aspect = effectiveHeight / Math.sqrt(form.B * form.L);
      if (aspect >= 3.0) {
        reasons.push(`高寬比 h/√(BL) = ${aspect.toFixed(2)} ≥ 3（須 < 3）`);
      }
    }
  }

  if (form.enclosure !== 'enclosed' && form.enclosure !== 'partial') {
    reasons.push('封閉型式須為封閉式或部分封閉式（開放式不適用）');
  }

  const regularRectangular = form.regular_rectangular && form.lowrise_regular_rectangular;
  const rigidDiaphragm = form.rigid_diaphragm && form.lowrise_rigid_diaphragm;
  const opposingAreasSimilar = form.opposing_areas_similar && form.lowrise_opposing_areas_similar;

  if (!regularRectangular) {
    reasons.push('須符合「近似矩形斷面」條件');
  }
  if (!rigidDiaphragm) {
    reasons.push('須符合「剛性樓版」條件');
  }
  if (!opposingAreasSimilar) {
    reasons.push('須符合「相對迎、背風面面積相近」條件');
  }

  if (form.roof_type === 'gable' && form.theta > 50.0) {
    reasons.push(`斜屋頂坡度 θ = ${form.theta.toFixed(1)}° > 50°（表 2.24 上限 50°）`);
  }

  return {
    eligible: reasons.length === 0,
    effectiveHeight,
    aspect,
    lb,
    reasons,
  };
}

// =============================================================================
//  2.12 設計風力組合
// =============================================================================

export function combineLoads(
  WD_hat: number,
  WD_bar: number,
  WL_hat: number,
  WT_hat: number
): number {
  return WD_bar + Math.hypot(WD_hat - WD_bar, WL_hat + WT_hat);
}

export function combineLoadsLinearized(
  WD_hat: number,
  WL_hat: number,
  WT_hat: number,
  G: number
): number {
  if (G <= 0.0) {
    throw new Error('陣風反應因子 G 必須大於 0');
  }
  const gustTerm = 1.128 * G;
  const alongwindFactor = 1.0 / gustTerm + (0.7 * (gustTerm - 1.0)) / gustTerm;
  return WD_hat * alongwindFactor + 0.7 * (WL_hat + WT_hat);
}

// =============================================================================
//  由 UI 表單狀態建構輸入並執行計算
// =============================================================================

function parseOptionalPositiveFloat(raw: string, label: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const val = Number(trimmed);
  if (!Number.isFinite(val) || val <= 0) {
    throw new Error(`${label} 必須為大於 0 的數值`);
  }
  return val;
}

export function getLocationLabel(form: WindFormState): string {
  if (form.locationMode === 'region') {
    return form.district && form.district !== '（全部行政區）'
      ? `${form.county}${form.district}`
      : form.county;
  }
  if (form.locationMode === 'island') {
    return `外島・${form.island} (${OUTLYING_ISLANDS[form.island] ?? form.v10c} m/s)`;
  }
  return `手動輸入 (V10=${form.v10c} m/s)`;
}

export function runWindFormCalculation(form: WindFormState): {
  result: WindCalculationResult | null;
  error: string | null;
} {
  try {
    const I = USAGE_FACTORS[form.usageCategory]?.factor ?? 1.0;
    let h = form.h;
    let n_levels = Math.round(form.n_levels);
    let story_heights: number[] | null = null;
    if (form.storyHeightMode === 'custom') {
      story_heights = parseStoryHeightText(form.storyHeightsText);
      h = Number(story_heights.reduce((s, v) => s + v, 0).toFixed(6));
      n_levels = story_heights.length;
    }

    const topo_feature = form.kztMode === 'topo' ? form.topo_feature : null;
    const topo_H = form.kztMode === 'topo' ? form.topo_H : 0.0;
    const topo_Lh = form.kztMode === 'topo' ? form.topo_Lh : 0.0;
    const topo_x = form.kztMode === 'topo' ? form.topo_x : 0.0;
    const location = getLocationLabel(form);

    if (form.method === 'general') {
      const needsSurface =
        form.calculation_mode === 'surface' ||
        ((form.calculation_mode === 'auto' || form.calculation_mode === 'simplified') &&
          (!form.rigid_diaphragm || !form.opposing_areas_similar));
      const surfaces = needsSurface ? parseSurfaceCsv(form.surfaceCsvText) : [];
      const inp: WindInput = {
        v10c: form.v10c,
        I,
        terrain: form.terrain,
        h,
        B: form.B,
        L: form.L,
        enclosure: form.enclosure,
        roof_type: form.roof_type,
        theta: form.theta,
        fn: parseOptionalPositiveFloat(form.fnText, 'X 向順風自然頻率 fn'),
        fa: parseOptionalPositiveFloat(form.faText, 'X 向橫風自然頻率 fa'),
        ft: parseOptionalPositiveFloat(form.ftText, 'X 向扭轉自然頻率 ft'),
        fn_orth: parseOptionalPositiveFloat(form.fnOrthText, 'Y 向順風自然頻率 fn'),
        fa_orth: parseOptionalPositiveFloat(form.faOrthText, 'Y 向橫風自然頻率 fa'),
        ft_orth: parseOptionalPositiveFloat(form.ftOrthText, 'Y 向扭轉自然頻率 ft'),
        beta: form.beta,
        Kzt: 1.0,
        topo_feature,
        topo_H,
        topo_Lh,
        topo_x,
        topo_site_qualified: form.topo_site_qualified,
        n_levels,
        story_heights,
        parapet_height: form.parapet_height,
        internal_volume: form.internal_volume,
        total_opening_area: form.total_opening_area,
        positive_opening_height: form.positive_opening_height,
        open_Cf: form.open_Cf,
        open_Ac: form.open_Ac,
        open_zAc: form.open_zAc,
        calculation_mode: form.calculation_mode,
        surfaces,
        regular_rectangular: form.regular_rectangular,
        rigid_diaphragm: form.rigid_diaphragm,
        opposing_areas_similar: form.opposing_areas_similar,
        location,
      };
      return { result: computeWindLoads(inp), error: null };
    } else {
      const inp: LowRiseInput = {
        v10c: form.v10c,
        I,
        terrain: form.terrain,
        h,
        B: form.B,
        L: form.L,
        roof_type: form.roof_type,
        theta: form.theta,
        Kzt_h: 1.0,
        topo_feature,
        topo_H,
        topo_Lh,
        topo_x,
        topo_site_qualified: form.topo_site_qualified,
        parapet_height: form.parapet_height,
        n_levels,
        story_heights,
        enclosure: form.enclosure,
        regular_rectangular: form.regular_rectangular && form.lowrise_regular_rectangular,
        rigid_diaphragm: form.rigid_diaphragm && form.lowrise_rigid_diaphragm,
        opposing_areas_similar: form.opposing_areas_similar && form.lowrise_opposing_areas_similar,
        location,
      };
      return { result: computeLowRise(inp), error: null };
    }
  } catch (err) {
    return {
      result: null,
      error: err instanceof Error ? err.message : '計算過程發生未知錯誤',
    };
  }
}
