export type TerrainCategory = 'A' | 'B' | 'C';
export type EnclosureType = 'open' | 'partial' | 'enclosed';
export type RoofType = 'flat' | 'gable';
export type TopoFeature = 'ridge' | 'cliff' | 'hill';
export type WindMethod = 'general' | 'low_rise';
export type WindCalculationMode = 'auto' | 'simplified' | 'surface';
export type WindDirectionKey = 'primary' | 'orthogonal';
export type SurfacePressureModel = 'cp' | 'net';
export type LocationInputMode = 'region' | 'island' | 'manual';
export type StoryHeightMode = 'uniform' | 'custom';
export type KztMode = 'flat' | 'topo';
export type UsageCategoryKey = '1' | '2' | '3' | '4' | '5';

export interface TerrainParam {
  alpha: number;
  zg: number;
  b: number;
  c: number;
  lambda: number;
  epsilon: number;
  zmin: number;
}

export interface UsageFactorItem {
  key: UsageCategoryKey;
  label: string;
  factor: number;
}

export interface WindSurfaceInput {
  name: string;
  direction: WindDirectionKey;
  z: number;
  q_height: number;
  area: number;
  Cp: number;
  normal_D: number;
  normal_L: number;
  normal_V: number;
  pressure_model: SurfacePressureModel;
}

/**
 * UI 表單狀態（完整涵蓋一般法與低矮建築物簡化法之所有欄位）
 */
export interface WindFormState {
  method: WindMethod;
  locationMode: LocationInputMode;
  county: string;
  district: string;
  island: string;
  v10c: number;
  usageCategory: UsageCategoryKey;
  terrain: TerrainCategory;

  // 建築物幾何
  h: number;
  B: number;
  L: number;
  parapet_height: number;
  n_levels: number;
  storyHeightMode: StoryHeightMode;
  storyHeightsText: string;

  // 地形係數 Kzt
  kztMode: KztMode;
  topo_feature: TopoFeature;
  topo_H: number;
  topo_Lh: number;
  topo_x: number;
  topo_site_qualified: boolean;

  // 建築物分類與內風壓 / 開放式參數
  enclosure: EnclosureType;
  internal_volume: number;
  total_opening_area: number;
  positive_opening_height: number;
  open_Cf: number;
  open_Ac: number;
  open_zAc: number;

  // 一般法動力參數（空白字串代表採用規範經驗式）
  fnText: string;
  faText: string;
  ftText: string;
  fnOrthText: string;
  faOrthText: string;
  ftOrthText: string;
  beta: number;

  // 一般法牆面計算路徑與逐表面 CSV
  calculation_mode: WindCalculationMode;
  surfaceCsvText: string;

  // 一般法各公式條件
  regular_rectangular: boolean;
  rigid_diaphragm: boolean;
  opposing_areas_similar: boolean;

  // 2.13 節低矮建築物適用條件
  lowrise_regular_rectangular: boolean;
  lowrise_rigid_diaphragm: boolean;
  lowrise_opposing_areas_similar: boolean;

  // 屋頂參數
  roof_type: RoofType;
  theta: number;
}

export interface WindInput {
  v10c: number;
  I: number;
  terrain: TerrainCategory;
  h: number;
  B: number;
  L: number;
  enclosure: EnclosureType;
  roof_type: RoofType;
  theta: number;
  fn: number | null;
  fa: number | null;
  ft: number | null;
  fn_orth: number | null;
  fa_orth: number | null;
  ft_orth: number | null;
  beta: number;
  Kzt: number;
  topo_feature: TopoFeature | null;
  topo_H: number;
  topo_Lh: number;
  topo_x: number;
  topo_site_qualified: boolean;
  n_levels: number;
  story_heights: number[] | null;
  parapet_height: number;
  internal_volume: number;
  total_opening_area: number;
  positive_opening_height: number;
  open_Cf: number;
  open_Ac: number;
  open_zAc: number;
  calculation_mode: WindCalculationMode;
  surfaces: WindSurfaceInput[];
  regular_rectangular: boolean;
  rigid_diaphragm: boolean;
  opposing_areas_similar: boolean;
  location: string;
}

export interface LowRiseInput {
  v10c: number;
  I: number;
  terrain: TerrainCategory;
  h: number;
  B: number;
  L: number;
  roof_type: RoofType;
  theta: number;
  Kzt_h: number;
  topo_feature: TopoFeature | null;
  topo_H: number;
  topo_Lh: number;
  topo_x: number;
  topo_site_qualified: boolean;
  parapet_height: number;
  n_levels: number;
  story_heights: number[] | null;
  enclosure: EnclosureType;
  regular_rectangular: boolean;
  rigid_diaphragm: boolean;
  opposing_areas_similar: boolean;
  location: string;
}

export interface FloorTributaryZone {
  floor: number;
  elevation: number;
  lower_boundary: number;
  upper_boundary: number;
  tributary_height: number;
}

export interface TopoComponents {
  K1: number;
  K2: number;
  K3: number;
  Kzt: number;
  applicable: boolean;
  feature?: TopoFeature;
}

export interface GustRigidResult {
  G: number;
  zbar: number;
  Iz: number;
  Lz: number;
  Q: number;
}

export interface GustFlexibleResult {
  Gf: number;
  zbar: number;
  Iz: number;
  Lz: number;
  Q: number;
  R: number;
  Rn: number;
  Rh: number;
  RB: number;
  RL: number;
  gR: number;
  Vz: number;
  N1: number;
  resonance_used_in_Gf: boolean;
}

export interface InternalPressureCase {
  GCpi: number;
  q_i: number;
}

export interface AlongwindLevelResult {
  z_bot?: number;
  z_top: number;
  z_mid: number;
  z_action?: number;
  z_tributary_top?: number;
  tributary_height?: number;
  q_height?: number;
  q_height_min?: number;
  Kzt: number;
  q_z: number;
  p_windward_ext?: number;
  p_leeward_ext?: number;
  p_windward_pos?: number;
  p_leeward_pos?: number;
  p_windward_neg?: number;
  p_leeward_neg?: number;
  p_windward: number;
  p_leeward: number;
  p_net: number;
  p_mean?: number;
  area: number;
  area_positive_D?: number;
  area_negative_D?: number;
  W_Dz: number;
  W_Dz_mean: number;
  W_L_static?: number;
  W_Vz?: number;
}

export interface SurfaceForceResult {
  name: string;
  z: number;
  q_height: number;
  area: number;
  Cp: number;
  q_external: number;
  p_external: number;
  GCpi_signed: number;
  q_i: number;
  pressure: number;
  force_D: number;
  force_L: number;
  force_V: number;
  normal_D: number;
  normal_L: number;
  normal_V: number;
  pressure_model: SurfacePressureModel;
}

export interface SurfaceCaseResult {
  GCpi: number;
  q_i: number;
  surfaces: SurfaceForceResult[];
  levels: AlongwindLevelResult[];
  base_shear_D: number;
  base_shear_D_mean: number;
  base_shear_L_static: number;
  vertical_force: number;
  overturning_moment_D: number;
}

export interface DirectionLoadResult {
  width: number;
  depth: number;
  calculation_method?: 'simplified' | 'surface';
  cp_windward?: number;
  cp_leeward?: number;
  cases?: Record<'positive' | 'negative', SurfaceCaseResult>;
  governing_case?: 'positive' | 'negative';
  levels: AlongwindLevelResult[];
  base_shear_D: number;
  base_shear_D_mean: number;
  base_shear_L_static?: number;
  vertical_force?: number;
  overturning_moment_D: number;
}

export interface SurfacePressureRangeLevel {
  z_top: number;
  p_windward: number;
  p_leeward: number;
  p_side: number;
}

export interface GeneralFlatRoofCase {
  internal_case: string;
  GCpi_signed: number;
  q_i: number;
  force_vertical: number;
}

export interface GeneralGableRoofCase {
  Cp: number;
  internal_case: string;
  GCpi_signed: number;
  q_i: number;
  force_horizontal: number;
  force_vertical: number;
}

export interface GeneralFlatRoofResult {
  type: '平屋頂';
  Cp: number;
  cases: GeneralFlatRoofCase[];
  governing: GeneralFlatRoofCase;
}

export interface GeneralGableRoofResult {
  type: '斜屋頂';
  theta: number;
  Cp_perpendicular_candidates: number[];
  Cp_parallel: number;
  perpendicular_cases: GeneralGableRoofCase[];
  parallel_cases: GeneralGableRoofCase[];
  governing_perpendicular: GeneralGableRoofCase;
  governing_parallel: GeneralGableRoofCase;
}

export type GeneralRoofResult = GeneralFlatRoofResult | GeneralGableRoofResult;

export interface GeneralParapetResult {
  q_p: number;
  p_windward: number;
  p_leeward: number;
  A_p: number;
  F_net: number;
}

export interface OpenStructureForceResult {
  q_zAc: number;
  G: number;
  Cf: number;
  Ac: number;
  zAc: number;
  F: number;
}

export interface CrosswindLevelForce {
  z_top: number;
  W_Lz: number;
}

export interface CrosswindResult {
  aspect?: number;
  fa?: number;
  applicable?: boolean;
  method: string;
  factor?: number;
  Vh?: number;
  U_nondim?: number;
  gL?: number;
  CL?: number;
  RLR?: number;
  level_forces: CrosswindLevelForce[];
  base_shear_L: number | null;
}

export interface TorsionLevelResult {
  z_top: number;
  M_Tz?: number;
  S_Tz?: number;
  BW_D_candidates?: Record<string, number>;
  BS_D_candidates?: Record<string, number>;
  controlling_direction?: string;
}

export interface TorsionResult {
  aspect?: number;
  ft?: number;
  applicable?: boolean;
  method: string;
  Vh?: number;
  U_nondim?: number;
  gT?: number;
  CT?: number;
  RTR?: number;
  BW_D_candidates?: Record<string, number>;
  BS_D_candidates?: Record<string, number>;
  controlling_direction?: string;
  level_torsion: TorsionLevelResult[];
  base_torsion: number | null;
}

export interface ComparisonMetric {
  surface: number | null;
  explanation: number | null;
  difference: number | null;
  relative_difference: number | null;
  consistent: boolean;
}

export interface RouteComparisonResult {
  reference_applicable: boolean;
  surface_source: string;
  metrics: {
    alongwind_primary: ComparisonMetric;
    alongwind_orthogonal: ComparisonMetric;
    crosswind_primary: ComparisonMetric;
    crosswind_orthogonal: ComparisonMetric;
    torsion_primary: ComparisonMetric;
    torsion_orthogonal: ComparisonMetric;
  };
  all_consistent: boolean;
  note: string;
}

export interface LoadCombinationSummary {
  required: boolean;
  exact_effect_formula?: string;
  linearized_effect_formula?: string;
  primary?: {
    WD_hat: number;
    WD_bar?: number;
    WL_hat: number | null;
    WT_hat: number | null;
  };
  orthogonal?: {
    WD_hat: number;
    WD_bar?: number;
    WL_hat: number | null;
    WT_hat: number | null;
  };
  surface_internal_cases?: Record<
    WindDirectionKey,
    Record<
      'positive' | 'negative',
      {
        WD_hat: number;
        WD_bar: number;
        WL_static: number;
        WV: number;
      }
    >
  >;
  note: string;
}

export interface GeneralWindResult {
  method: 'general';
  input: WindInput;
  warnings: string[];
  notes: string[];
  applicable: boolean;
  fn: number;
  fa: number;
  ft: number;
  fn_orth: number;
  fa_orth: number;
  ft_orth: number;
  is_flexible: boolean;
  is_flexible_orth: boolean;
  gust: GustRigidResult | GustFlexibleResult;
  gust_orth: GustRigidResult | GustFlexibleResult;
  gust_rigid: GustRigidResult;
  gust_rigid_orth: GustRigidResult;
  gust_flexible: GustFlexibleResult;
  gust_flexible_orth: GustFlexibleResult;
  G_type: string;
  G_type_orth: string;
  G: number;
  G_orth: number;
  GCpi_base: number;
  Ri: number;
  GCpi: number;
  Kzt_h: number;
  topo_applied: boolean;
  topo?: TopoComponents;
  q_h: number;
  internal_pressure_cases: Record<'positive' | 'negative', InternalPressureCase>;
  open_structure: boolean;
  open_force?: OpenStructureForceResult;
  calculation_method?: 'simplified' | 'surface';
  simplified_eligible?: boolean;
  surface_input_source?: 'generated_rectangular_walls' | 'user';
  surface_load_cases?: Record<WindDirectionKey, Record<'positive' | 'negative', SurfaceCaseResult>>;
  surface_pressure_cases?: Record<'positive' | 'negative', SurfacePressureRangeLevel[]>;
  analysis_note?: string;
  directions?: Record<WindDirectionKey, DirectionLoadResult>;
  cp_windward?: number;
  cp_leeward?: number;
  levels: AlongwindLevelResult[];
  base_shear_D: number;
  base_shear_D_mean: number;
  overturning_moment_D: number;
  roof?: GeneralRoofResult;
  parapet?: GeneralParapetResult;
  crosswind: CrosswindResult;
  torsion: TorsionResult;
  crosswind_orthogonal?: CrosswindResult;
  torsion_orthogonal?: TorsionResult;
  route_comparison?: RouteComparisonResult;
  component_applicability?: {
    alongwind: boolean;
    crosswind_primary: boolean;
    torsion_primary: boolean;
    crosswind_orthogonal: boolean;
    torsion_orthogonal: boolean;
  };
  load_combinations: LoadCombinationSummary;
}

export interface LowRiseLevelResult {
  z_bot: number;
  z_top: number;
  z_mid: number;
  z_tributary_top: number;
  tributary_height: number;
  A_z: number;
  S_Dz: number;
}

export interface LowRiseFlatRoofResult {
  type: '平屋頂';
  S_RP_uplift: number;
}

export interface LowRiseGableRoofResult {
  type: '斜屋頂';
  theta: number;
  Cpc1: number;
  Cpc2: number;
  Cpc3: number;
  S_R_perp_h: number;
  S_R_perp_v: number;
  S_R_par_v: number;
}

export type LowRiseRoofResult = LowRiseFlatRoofResult | LowRiseGableRoofResult;

export interface LowRiseParapetResult {
  A_p: number;
  h_p: number;
  Kzt_hp: number;
  S_pL: number;
  A_p_orth?: number;
  S_pL_orth?: number;
}

export interface LowRiseDirectionResult {
  width: number;
  depth: number;
  base_shear_D: number;
  overturning_moment_D: number;
  levels: LowRiseLevelResult[];
}

export interface LowRiseEligibilityResult {
  eligible: boolean;
  effectiveHeight: number | null;
  aspect: number | null;
  lb: number | null;
  reasons: string[];
}

export interface LowRiseWindResult {
  method: 'low_rise';
  input: LowRiseInput;
  warnings: string[];
  applicable: boolean;
  lambda: number;
  IV2: number;
  Kzt_h: number;
  topo_applied: boolean;
  topo?: TopoComponents;
  levels: LowRiseLevelResult[];
  base_shear_D: number;
  overturning_moment_D: number;
  directions: Record<WindDirectionKey, LowRiseDirectionResult>;
  roof: LowRiseRoofResult;
  parapet?: LowRiseParapetResult;
  crosswind: CrosswindResult;
  crosswind_orthogonal: CrosswindResult;
  torsion: TorsionResult;
  torsion_orthogonal: TorsionResult;
  load_combinations: LoadCombinationSummary;
}

export type WindCalculationResult = GeneralWindResult | LowRiseWindResult;

export interface WindTableColumn {
  id: string;
  heading: string;
  align: 'left' | 'center' | 'right';
}

export interface WindTableModel {
  id: string;
  title: string;
  columns: WindTableColumn[];
  rows: string[][];
  footer: string;
}

export interface SavedWindRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  form: WindFormState;
  summary: {
    methodLabel: string;
    locationLabel: string;
    terrainLabel: string;
    dimensionsLabel: string;
    v10c: number;
    baseShearDTf: number;
  };
}
