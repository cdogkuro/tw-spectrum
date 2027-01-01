import {
  CaseResults,
  EtabsBeamDesignRecord,
  ForceStation,
  FrameDef,
  FrameForceResult,
  getMidasRebarForFrame,
  hasMidasRebarData,
  MidasBeamRebarDesign,
  MidasBeamSectionRebar,
  MidasColumnRebarDesign,
  MidasMemberRebarDesign,
  MidasRebarSortMode,
  StructuralModel,
} from '../types/structural';
import { resolveBeamJointAxisLabels } from './gridAxes';
import {
  calcStirrupCornerBarInsetCm,
  calcStirrupInsideBendRadiusCm,
  evaluateRowLateralSupport,
  type RowLateralSupportEval,
} from './stirrupHookGeometry';
import {
  getColumnPlanScheduleOrientation,
  projectColumnWidthAlongPlanDir,
} from './localAxes';
import { stripStoryPrefixFromLabel } from './storyConvention';

export { calcStirrupCornerBarInsetCm, calcStirrupInsideBendRadiusCm };

export interface RebarSpec {
  size: string; // e.g. '#8'
  metricName: string; // e.g. 'D25'
  db: number; // cm
  area: number; // cm^2
}

/** Taiwan CNS 560 standard deformed bar properties */
export const CNS_REBAR_TABLE: RebarSpec[] = [
  { size: '#3', metricName: 'D10', db: 0.953, area: 0.713 },
  { size: '#4', metricName: 'D13', db: 1.27, area: 1.267 },
  { size: '#5', metricName: 'D16', db: 1.59, area: 1.986 },
  { size: '#6', metricName: 'D19', db: 1.91, area: 2.865 },
  { size: '#7', metricName: 'D22', db: 2.22, area: 3.871 },
  { size: '#8', metricName: 'D25', db: 2.54, area: 5.067 },
  { size: '#9', metricName: 'D29', db: 2.87, area: 6.469 },
  { size: '#10', metricName: 'D32', db: 3.22, area: 8.143 },
  { size: '#11', metricName: 'D36', db: 3.58, area: 10.06 },
];

export const STIRRUP_SPACING_CANDIDATES_CM = [7.5, 10, 12, 12.5, 15, 17.5, 20, 25, 30] as const;

export const DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM: number[] = [10, 12, 15, 20, 25];

/**
 * Conservatively snap a computed/imported stirrup spacing (cm) down to the largest
 * standard construction spacing <= rawCm (e.g., Midas Gen 23 cm -> 20 cm, 13 cm -> 12 cm).
 * When allowedSpacings is empty, returns the raw spacing unchanged.
 */
export function snapConservativeStirrupSpacing(
  rawCm: number,
  allowedSpacings?: number[]
): number {
  const raw = Math.max(5, Number(rawCm) || 15);
  if (!allowedSpacings || allowedSpacings.length === 0) {
    return Number(raw.toFixed(1));
  }
  const sorted = [...allowedSpacings].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return Number(raw.toFixed(1));
  let chosen = sorted[0];
  for (const s of sorted) {
    if (s <= raw + 1e-6) {
      chosen = s;
    } else {
      break;
    }
  }
  return chosen;
}

export interface BeamDetailingZoneRatios {
  /** 梁上層主筋截斷點 - 外側係數 (a)，預設 0.300 */
  topOuterRatio: number;
  /** 梁上層主筋截斷點 - 內側係數 (b)，預設 0.300 */
  topInnerRatio: number;
  /** 梁下層主筋截斷點 - 外側係數 (c)，預設 0.125 */
  botOuterRatio: number;
  /** 梁下層主筋截斷點 - 內側係數 (d)，預設 0.200 */
  botInnerRatio: number;
  /** 梁肋筋配置範圍 - 兩端箍筋 (e)，預設 0.250 (且 >= 2H) */
  stirrupEndRatio: number;
  /** 梁肋筋配置範圍 - 中間箍筋 (f)，預設 0.500 (2e + f = 1) */
  stirrupMidRatio: number;
}

export interface BeamDetailingSettings {
  girder: BeamDetailingZoneRatios;
  secondary: BeamDetailingZoneRatios;
}

export const DEFAULT_GIRDER_DETAILING_RATIOS: BeamDetailingZoneRatios = {
  topOuterRatio: 0.3,
  topInnerRatio: 0.3,
  botOuterRatio: 0.125,
  botInnerRatio: 0.2,
  stirrupEndRatio: 0.25,
  stirrupMidRatio: 0.5,
};

export const DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS: BeamDetailingZoneRatios = {
  topOuterRatio: 0.25,
  topInnerRatio: 0.25,
  botOuterRatio: 0.125,
  botInnerRatio: 0.2,
  stirrupEndRatio: 0.25,
  stirrupMidRatio: 0.5,
};

export const DEFAULT_BEAM_DETAILING_SETTINGS: BeamDetailingSettings = {
  girder: { ...DEFAULT_GIRDER_DETAILING_RATIOS },
  secondary: { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS },
};

export function getBeamDetailingRatios(
  params?: Pick<ConcreteDesignParams, 'beamDetailing'>,
  beamKind: 'girder' | 'secondary' = 'girder'
): BeamDetailingZoneRatios {
  const base =
    beamKind === 'secondary'
      ? DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS
      : DEFAULT_GIRDER_DETAILING_RATIOS;
  const custom = params?.beamDetailing?.[beamKind];
  if (!custom) return base;
  const clamp = (v: number, lo: number, hi: number, fallback: number) =>
    Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
  const stirrupEndRatio = clamp(custom.stirrupEndRatio, 0.05, 0.45, base.stirrupEndRatio);
  const stirrupMidRatio = Number(
    Math.max(0.1, Math.min(0.9, 1 - 2 * stirrupEndRatio)).toFixed(3)
  );
  return {
    topOuterRatio: clamp(custom.topOuterRatio, 0.1, 0.46, base.topOuterRatio),
    topInnerRatio: clamp(custom.topInnerRatio, 0.1, 0.46, base.topInnerRatio),
    botOuterRatio: clamp(custom.botOuterRatio, 0.05, 0.45, base.botOuterRatio),
    botInnerRatio: clamp(custom.botInnerRatio, 0.05, 0.45, base.botInnerRatio),
    stirrupEndRatio,
    stirrupMidRatio,
  };
}

/**
 * Compute beam end stirrup zone length (cm):
 * - Girder (大梁): max(e * Ln, 2H), per SMRF plastic hinge confinement requirement.
 * - Secondary beam (小梁): e * Ln (no mandatory >= 2H seismic hinge constraint).
 * Both are safely bounded to <= 0.46 Ln.
 */
export function computeBeamStirrupEndZoneCm(
  sp: Pick<BeamRebarDesignResult, 'lengthCm' | 'h'>,
  params?: Pick<ConcreteDesignParams, 'beamDetailing'>,
  beamKind: 'girder' | 'secondary' = 'girder'
): number {
  const ratios = getBeamDetailingRatios(params, beamKind);
  const lnCm = Math.max(sp.lengthCm, 50);
  const raw =
    beamKind === 'secondary'
      ? Math.max(20, lnCm * ratios.stirrupEndRatio)
      : Math.max(2 * sp.h, lnCm * ratios.stirrupEndRatio);
  return Math.min(Math.round(raw), Math.floor(lnCm * 0.46));
}

export interface ConcreteDesignParams {
  fc: number; // kgf/cm^2 (e.g. 280, 350, 420)
  fy: number; // kgf/cm^2 (e.g. 4200 for SD420W)
  fyt: number; // kgf/cm^2 (e.g. 4200 or 2800 for stirrups, fys)
  cover: number; // cm (default 4.0 cm)
  /** Nominal maximum size of coarse aggregate d_agg (cm, default 1.9 cm = 3/4" 六分石) for §25.2.1 / §25.2.3 */
  maxAggSizeCm?: number;
  seismicClass: 'SMRF' | 'IMRF'; // 耐震特別抗彎矩構架 / 中度抗彎矩構架
  preferredBeamBar: string; // e.g. '#8'
  preferredColBar: string; // e.g. '#8'
  preferredStirrup: string; // e.g. '#4'
  /** When true (default for .mgn models), each member uses its own f'c/fy/fys from DesignMaterialTable */
  useMemberMaterial?: boolean;
  /** User-configured standard construction stirrup spacings (cm); empty = keep raw Midas/code values */
  allowedStirrupSpacings?: number[];
  /** User-configured girder & secondary beam rebar cutoff and stirrup zone ratio settings (a, b, c, d, e, f) */
  beamDetailing?: BeamDetailingSettings;
  overrideB?: number; // optional manual section width override (cm)
  overrideH?: number; // optional manual section depth override (cm)
}

export const DEFAULT_CONCRETE_PARAMS: ConcreteDesignParams = {
  fc: 350,
  fy: 4200,
  fyt: 4200,
  cover: 4.0,
  maxAggSizeCm: 1.9,
  seismicClass: 'SMRF',
  preferredBeamBar: '#8',
  preferredColBar: '#8',
  preferredStirrup: '#4',
  useMemberMaterial: true,
  // undefined = auto: preserve exact Midas Gen spacing in 'midas' mode, snap to DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM in 'recalc' mode
  allowedStirrupSpacings: undefined,
  beamDetailing: {
    girder: { ...DEFAULT_GIRDER_DETAILING_RATIOS },
    secondary: { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS },
  },
};

function inferYieldKgfFromGrade(grade: string | undefined, fallback = 4200): number {
  const g = (grade || '').trim().toUpperCase();
  if (!g) return fallback;
  const m = g.match(/(?:SD|SHD|HD|HRB|SR|B)\s*(\d{3,4})/);
  if (m) {
    const v = Number(m[1]);
    if (Number.isFinite(v) && v > 0) return v <= 1000 ? v * 10 : Math.round(v);
  }
  const astm = g.match(/(?:GRADE|GR\.?)\s*(\d{2,3})/);
  if (astm) {
    const ksi = Number(astm[1]);
    if (ksi === 40) return 2800;
    if (ksi === 60) return 4200;
    if (ksi === 75) return 5250;
    if (ksi === 80) return 5600;
  }
  return fallback;
}

/**
 * Derive initial ConcreteDesignParams directly from an imported model's `.mgn` DesignMaterialTable
 * or ETABS `.accdb` Material Properties tables (preserving exact f'c, fy, fys and enabling per-member materials).
 */
export function deriveConcreteParamsFromModel(
  model: StructuralModel,
  base: ConcreteDesignParams = DEFAULT_CONCRETE_PARAMS
): ConcreteDesignParams {
  const m = model.midasMaterial ?? model.etabsMaterial;
  if (!m) {
    return {
      ...base,
      useMemberMaterial: false,
      overrideB: undefined,
      overrideH: undefined,
    };
  }
  const fc = m.fcKgfCm2 > 0 ? Math.round(m.fcKgfCm2) : base.fc;
  const fy = m.fyKgfCm2 && m.fyKgfCm2 > 0 ? Math.round(m.fyKgfCm2) : inferYieldKgfFromGrade(m.mainRebarGrade, base.fy);
  const fyt =
    m.fysKgfCm2 && m.fysKgfCm2 > 0 ? Math.round(m.fysKgfCm2) : inferYieldKgfFromGrade(m.subRebarGrade, base.fyt);
  return {
    ...base,
    fc,
    fy,
    fyt,
    useMemberMaterial: true,
    allowedStirrupSpacings: hasMidasRebarData(model) ? undefined : base.allowedStirrupSpacings,
    overrideB: undefined,
    overrideH: undefined,
  };
}

/**
 * Resolve effective f'c, fy, fys (fyt) for an individual beam/column member.
 * When `params.useMemberMaterial !== false` and the frame carries `.mgn` DesignMaterialTable
 * strengths (e.g. C350 on 2F/3F vs C280 on 4F/Roof), those exact strengths govern that member.
 */
export function resolveFrameConcreteParams(
  frame: FrameDef,
  params: ConcreteDesignParams
): ConcreteDesignParams {
  if (params.useMemberMaterial === false) return params;
  const fc = frame.fcKgfCm2 && frame.fcKgfCm2 > 0 ? Math.round(frame.fcKgfCm2) : params.fc;
  const fy = frame.fyKgfCm2 && frame.fyKgfCm2 > 0 ? Math.round(frame.fyKgfCm2) : params.fy;
  const fyt = frame.fysKgfCm2 && frame.fysKgfCm2 > 0 ? Math.round(frame.fysKgfCm2) : params.fyt;
  if (fc === params.fc && fy === params.fy && fyt === params.fyt) return params;
  return { ...params, fc, fy, fyt };
}

/** Format unique numeric material values across one or more designs (e.g. "280" or "280/350") */
export function formatUniqueStrengthLabel(values: Array<number | undefined>, fallback: number): string {
  const uniq = Array.from(
    new Set(
      values
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
        .map((v) => Math.round(v))
    )
  ).sort((a, b) => a - b);
  return uniq.length > 0 ? uniq.join('/') : String(Math.round(fallback));
}

export interface CodeCheckItem {
  clause: string;
  title: string;
  requirement: string;
  provided: string;
  passed: boolean;
}

export interface BeamZoneRebar {
  zoneName: string; // 左端 / 跨中 / 右端
  muNegKnm: number; // kN·m (negative / top tension)
  muPosKnm: number; // kN·m (positive / bottom tension)
  asTopReq: number; // cm^2
  asBotReq: number; // cm^2
  topCount: number;
  topBar: RebarSpec;
  /** Optional distinct bar spec for top Layer 2 when Midas Gen specifies different diameter */
  topBar2?: RebarSpec;
  topLayers: [number, number]; // [outer row, inner row]
  topProvided: number; // cm^2
  botCount: number;
  botBar: RebarSpec;
  /** Optional distinct bar spec for bottom Layer 2 when Midas Gen specifies different diameter */
  botBar2?: RebarSpec;
  botLayers: [number, number];
  botProvided: number; // cm^2
  phiMnTopKnm: number;
  phiMnBotKnm: number;
  rhoTop: number;
  rhoBot: number;
}

export interface BeamRebarDesignResult {
  kind: 'beam';
  frameId: string;
  label: string;
  story: string;
  sectionLabel: string;
  b: number; // cm
  h: number; // cm
  /** Effective concrete & rebar strengths (kgf/cm²) actually used for this member's design/checks */
  fc?: number;
  fy?: number;
  fyt?: number;
  lengthCm: number; // cm
  d: number; // effective depth cm
  beta1: number;
  rhoMin: number;
  rhoMax: number;
  zones: {
    left: BeamZoneRebar;
    mid: BeamZoneRebar;
    right: BeamZoneRebar;
  };
  stirrupBar: RebarSpec;
  stirrupLegs: number;
  /** Governing stirrup + crosstie legs at Left end (2h zone), Midspan, and Right end (2h zone) */
  stirrupLegsLeft?: number;
  stirrupLegsMid?: number;
  stirrupLegsRight?: number;
  /** Distance from support face to first closed stirrup (cm, code limit <= 5.0 cm) */
  firstStirrupOffsetCm?: number;
  /** Max clear distance (cm) from an unsupported bar to a laterally supported bar in 2h zones (code limit <= 15.0 cm) */
  endMaxUnsupportedClearCm?: number;
  /** Minimum actual horizontal clear spacing between beam longitudinal bars (cm, §25.2.1) */
  minBarClearSpacingCm?: number;
  /** Governing required horizontal clear spacing max(2.5, db, 4/3 d_agg) (cm, §25.2.1) */
  reqBarClearSpacingCm?: number;
  /** Clear vertical spacing between Layer 1 and Layer 2 bars when multi-layer (cm, §25.2.2 >= 2.5 cm) */
  layerClearSpacingCm?: number;
  endZoneLengthCm: number; // 2h (or max(2h, Ln/4) in Midas Gen) confinement length
  stirrupSpacingEndCm: number; // s0 (governing end spacing)
  stirrupSpacingLeftCm?: number; // optional distinct left-end spacing (Midas Gen End I)
  stirrupSpacingRightCm?: number; // optional distinct right-end spacing (Midas Gen End J)
  stirrupSpacingMidCm: number; // s_mid
  vuMaxKnm: number; // actually kN
  vcKn: number;
  vsReqKn: number;
  phiVnEndKn: number;
  checks: CodeCheckItem[];
  allPassed: boolean;
  rebarSummaryText: string;
  /** True column-to-column clear span Ln (cm) */
  clearSpanCm?: number;
  /** Center-to-center distance between column/support centerlines (cm) */
  centerToCenterCm?: number;
  /** Actual left support column width along beam axis (cm) */
  leftColWidthCm?: number;
  /** Actual right support column width along beam axis (cm) */
  rightColWidthCm?: number;
  /** Crossing structural grid axis ID at left support column (e.g. 'X1', 'Y2', 'Y1/Y5') */
  leftColAxisLabel?: string | null;
  /** Crossing structural grid axis ID at right support column (e.g. 'X2', 'Y3') */
  rightColAxisLabel?: string | null;
  /** In-plane lower column slope (dx along beam axis per downward dz; 0 = vertical) */
  leftColLowerSlope?: number;
  /** In-plane upper column slope (dx along beam axis per upward dz; 0 = vertical) */
  leftColUpperSlope?: number;
  /** In-plane lower column slope at right support */
  rightColLowerSlope?: number;
  /** In-plane upper column slope at right support */
  rightColUpperSlope?: number;
  /** True when another beam continues past the left support column (interior support condition) */
  leftContinues?: boolean;
  /** True when another beam continues past the right support column (interior support condition) */
  rightContinues?: boolean;
  /** Constituent sub-element frame IDs when merged across intermediate secondary beam(s) */
  mergedFrameIds?: string[];
  /** Constituent sub-element labels when merged across intermediate secondary beam(s) */
  mergedLabels?: string[];
  /** Positions of intermediate secondary-beam intersections measured from left column face (cm) */
  secondaryBeamOffsetsCm?: number[];
}

export interface ColumnBarCoord {
  x: number; // cm from bottom-left of section (0..b)
  y: number; // cm from bottom-left of section (0..h)
  /** 1 = outer perimeter ring (default), 2 = inner 2nd row when 1st row exceeds §25.2.3 clear spacing */
  layer?: 1 | 2;
}

export interface ColumnPMPoint {
  phiPnKn: number;
  phiMnKnm: number;
}

export interface ColumnFaceSpacingDetail {
  /** Face dimension cm (b for X-face, h for Y-face) */
  faceDimCm: number;
  /** Number of outer perimeter longitudinal bars along this face (nx or ny) */
  outerBarCount: number;
  /** §25.3.2 stirrup inside bend radius r_i (cm) */
  stirrupBendRadiusCm: number;
  /** §25.3.2 corner bar inward inset δ_bend (cm) */
  bendInsetCm: number;
  /** Corner-to-corner longitudinal bar center span L_ctc (cm) */
  ctcSpanCm: number;
  /** Adjacent longitudinal bar center-to-center spacing s_ctc (cm) */
  adjacentCtcCm: number;
  /** Adjacent longitudinal bar clear spacing s_clr = s_ctc - db (cm) */
  adjacentClearCm: number;
  /** Alternate-bar center-to-center spacing 2 * s_ctc (cm) when outerBarCount >= 3 */
  alternateCtcCm: number;
  /** Whether alternate-bar skipping is permitted in End zone lo */
  canSkipAlternateEnd: boolean;
  /** Exact reason if alternate-bar skipping is disallowed in End zone lo */
  endSkipBlockedReason?: 'high_axial_or_fc' | 'clear_gt_15' | 'hx_gt_limit';
  /** Minimum required perpendicular legs in End zone lo (§18.4.5.2) */
  minLegsEnd: number;
  /** Provided perpendicular legs in End zone lo (legsY for X-face, legsX for Y-face) */
  providedLegsEnd: number;
  /** Supported bar indices (0-based along this face) in End zone lo */
  supportedIndicesEnd: number[];
  /** Whether interior crossties exist on this face in End zone lo (outer hoop only has no hx) */
  hasCrosstieEnd: boolean;
  /** Actual hx center-to-center spacing in End zone lo (cm; 0 when no crosstie) */
  hxEndCm: number;
  /** Max clear distance from any unsupported bar to adjacent supported bar in End zone lo (cm) */
  maxUnsupClearEndCm: number;
  /** End-zone lateral support pass flag (§18.4.5.2) */
  endPassed: boolean;
  /** Minimum required perpendicular legs in Mid non-confined zone (§18.4.5.5 & §25.7.2.3) */
  minLegsMid: number;
  /** Provided perpendicular legs in Mid zone */
  providedLegsMid: number;
  /** Supported bar indices in Mid zone */
  supportedIndicesMid: number[];
  /** Whether interior crossties exist on this face in Mid zone */
  hasCrosstieMid: boolean;
  /** Actual hx center-to-center spacing in Mid zone (cm; 0 when no crosstie) */
  hxMidCm: number;
  /** Max unsupported clear distance in Mid zone (cm) */
  maxUnsupClearMidCm: number;
  /** Mid-zone lateral support pass flag (§25.7.2.3) */
  midPassed: boolean;
}

export interface ColumnClause1845Detail {
  /** Concrete clear cover used for stirrup/main-bar spacing geometry (cm) */
  coverCm: number;
  /** Axial load ratio Pu / (Ag * f'c) */
  axialLoadRatio: number;
  /** True when Pu > 0.3*Ag*f'c or f'c > 700 kgf/cm² (§18.4.5.2(f) & Table 18.4.5.4 high-confinement trigger) */
  isHighAxialOrFc: boolean;
  /** Governing §18.4.5.2 subclause ('18.4.5.2(f)' vs '18.4.5.2(e)') */
  lateralSupportClause: '18.4.5.2(e)' | '18.4.5.2(f)';
  /** Governing hx limit in End zone lo: 20.0 cm for §18.4.5.2(f), 35.0 cm for §18.4.5.2(e) */
  hxLimitEndCm: number;
  /** True iff at least one direction has interior crossties in End zone lo (outer hoop only -> no hx) */
  hasHxEnd: boolean;
  /** True iff at least one direction has interior crossties in Mid zone */
  hasHxMid: boolean;
  /** X-face (width b, nx outer bars, tied by legsY vertical legs) detailed calculation */
  xFace: ColumnFaceSpacingDetail;
  /** Y-face (depth h, ny outer bars, tied by legsX horizontal legs) detailed calculation */
  yFace: ColumnFaceSpacingDetail;
  /** §18.4.5.1 confinement length components */
  loMinSectionCm: number;
  loMinSpanCm: number;
  loMinAbsCm: number;
  loCm: number;
  /** §18.4.5.3 spacing limit components */
  dbMultiplier: number;
  sMaxQuarterDimCm: number;
  sMaxDbCm: number;
  s0XCm?: number;
  s0YCm?: number;
  s0FormulaCm?: number;
  sMaxEndCm: number;
  sMaxMidCm: number;
  /** §18.4.5.4 (Table 18.4.5.4) confinement steel area & back-solved spacing breakdown */
  achCm2: number;
  bcXCm: number;
  bcYCm: number;
  ashXCm2: number;
  ashYCm2: number;
  ashRatioA: number;
  ashRatioB: number;
  kf: number;
  nl: number;
  kn: number;
  ashRatioC?: number;
  ashRatioReq: number;
  ashReqXPerCm: number;
  ashProvXPerCm: number;
  ashReqYPerCm: number;
  ashProvYPerCm: number;
  /** Back-solved max confinement spacing from Eq.(a): Ash / (0.3 * bc * (f'c/fyt) * (Ag/Ach - 1)) */
  sMax1XCm: number;
  sMax1YCm: number;
  sMax1Cm: number;
  /** Back-solved max confinement spacing from Eq.(b): Ash / (0.09 * bc * (f'c/fyt)) */
  sMax2XCm: number;
  sMax2YCm: number;
  sMax2Cm: number;
  /** Back-solved max confinement spacing from Eq.(c) for high axial load / high strength */
  sMax3XCm?: number;
  sMax3YCm?: number;
  sMax3Cm?: number;
  /** Controlling §18.4.5.4 spacing limit per axis and overall */
  sMaxAshXCm: number;
  sMaxAshYCm: number;
  sMaxAshCm: number;
  /** Final governing confinement zone spacing limit: min(§18.4.5.3 sMaxEndCm, §18.4.5.4 sMaxAshCm) */
  sMaxGovEndCm: number;
  ashPassed: boolean;
}

export interface ColumnRebarDesignResult {
  kind: 'column';
  frameId: string;
  label: string;
  story: string;
  sectionLabel: string;
  b: number; // cm (Global Plan X horizontal dimension in column schedule)
  h: number; // cm (Global Plan Y vertical dimension in column schedule)
  /** Element Beta Angle (degrees) from Midas Gen / ETABS */
  betaAngleDeg?: number;
  /** Which Midas local axis ('z'=H or 'y'=B) aligns with Global Plan X (horizontal) */
  localAxisX?: 'z' | 'y';
  /** Which Midas local axis ('y'=B or 'z'=H) aligns with Global Plan Y (vertical) */
  localAxisY?: 'y' | 'z';
  /** Effective concrete & rebar strengths (kgf/cm²) actually used for this column's design/checks */
  fc?: number;
  fy?: number;
  fyt?: number;
  lengthCm: number; // cm
  ag: number; // cm^2
  puKn: number; // positive = compression
  muKnm: number;
  vuKn: number;
  mainBar: RebarSpec;
  nx: number; // outer bars along X face (including corners)
  ny: number; // outer bars along Y face (including corners)
  /** Number of bars automatically placed on inner 2nd row when 1st row cannot satisfy §25.2.3 */
  innerBarCount?: number;
  /** Minimum actual pairwise clear spacing across all column longitudinal bars (cm, §25.2.3) */
  minBarClearSpacingCm?: number;
  /** Required minimum clear spacing max(4.0, 1.5*db, 4/3*d_agg) (cm, §25.2.3) */
  reqBarClearSpacingCm?: number;
  totalBars: number;
  astProvided: number; // cm^2
  rhoG: number; // longitudinal steel ratio
  barCoords: ColumnBarCoord[];
  stirrupBar: RebarSpec;
  /** Mid-zone (non-confined) stirrup bar spec; defaults to `stirrupBar` when omitted */
  stirrupBarMid?: RebarSpec;
  legsX: number; // total hoop+crosstie legs resisting X shear (End zone lo)
  legsY: number; // total hoop+crosstie legs resisting Y shear (End zone lo)
  /** Mid-zone total hoop+crosstie legs resisting X shear; defaults to `legsX` when omitted */
  legsXMid?: number;
  /** Mid-zone total hoop+crosstie legs resisting Y shear; defaults to `legsY` when omitted */
  legsYMid?: number;
  hxCm: number; // max horizontal spacing between tied bars (End zone lo)
  /** Mid-zone max horizontal spacing between tied bars (cm) */
  hxMidCm?: number;
  loCm: number; // plastic hinge confinement length
  stirrupSpacingEndCm: number; // s0
  stirrupSpacingMidCm: number; // s_mid
  ashReqPerCm: number; // cm^2/cm
  ashProvPerCm: number; // cm^2/cm
  /** Detailed Taiwan 112 concrete code §18.4.5 column spacing & confinement breakdown */
  clause1845?: ColumnClause1845Detail;
  phiVnKn: number;
  pmCurve: ColumnPMPoint[];
  pmUtilization: number;
  checks: CodeCheckItem[];
  allPassed: boolean;
  rebarSummaryText: string;
}

/** Resolve column mid-zone (non-confined) transverse reinforcement with safe fallback to end-zone specs */
export function getColumnMidZoneStirrup(design: ColumnRebarDesignResult): {
  stirrupBar: RebarSpec;
  legsX: number;
  legsY: number;
  spacingCm: number;
  hxCm: number;
} {
  return {
    stirrupBar: design.stirrupBarMid ?? design.stirrupBar,
    legsX: design.legsXMid ?? design.legsX,
    legsY: design.legsYMid ?? design.legsY,
    spacingCm: design.stirrupSpacingMidCm,
    hxCm: design.hxMidCm ?? design.hxCm,
  };
}

export interface ColumnElevationLapSpliceBar {
  index: number;
  /** Nominal longitudinal bar X from left concrete face (cm) */
  xCm: number;
  /** Whether this bar splices on the current story (50% alternating per floor: 每2層搭接一次) */
  hasSplice: boolean;
  /** Inward-cranked lapped upper-bar X from left concrete face (cm) */
  innerXCm: number;
  /** Inward offset direction toward column centerline (+1 = right, -1 = left) */
  inwardDir: 1 | -1;
  /** Top of 1:6 inward crank along upper bar (cm measured UP from column bottom face y = 0) */
  crankTopYCm: number;
  /** Top of lap overlap / termination of lower bar (cm UP from y = 0) */
  lapTopYCm: number;
  /** Bottom of lap overlap / termination of upper cranked bar (cm UP from y = 0) */
  lapBotYCm: number;
}

export interface ColumnElevationLapSplicePlan {
  /** Story parity (0 = odd floors 1F/3F/5F..., 1 = even floors 2F/4F/6F...) for every-2-story alternating splices */
  storyParity: 0 | 1;
  /** Code Class B tension lap splice length lst = 1.3 * ld rounded up to 5 cm (cm) */
  lapLenCodeCm: number;
  /** Drawn lap splice length centered at Hn/2, clamped within the central Hn/2 splice zone (cm) */
  lapLenDrawCm: number;
  /** Central splice zone bounds [Hn/4 .. 3*Hn/4] (cm UP from column bottom) */
  spliceZoneBotYCm: number;
  spliceZoneTopYCm: number;
  /** Lap overlap bounds centered at Hn/2 (cm UP from column bottom) */
  lapBotYCm: number;
  lapTopYCm: number;
  /** Number of bars spliced on this story (50% of design.totalBars) */
  splicedBarCount: number;
  /** Confined transverse hoop spacing across the lap splice length per §18.4.4.3 (cm) */
  lapHoopSpacingCm: number;
  /** Longitudinal bar elevation geometry (50% spliced at Hn/2 + 50% continuous pass-through) */
  bars: ColumnElevationLapSpliceBar[];
  /** Column shaft hoop Y positions (cm UP from bottom): dense in lo & lap zone, sMid in between */
  hoopYsCm: number[];
}

/**
 * Resolve 2-story alternating splice parity from a Taiwan story label:
 * - Odd stories (1F, 3F, 5F, ..., B2F, B4F, R1F) -> parity 0 (bars 0, 2, 4... splice at Hn/2)
 * - Even stories (2F, 4F, 6F, ..., B1F, B3F, R2F) -> parity 1 (bars 1, 3, 5... splice at Hn/2)
 * Thus each bar splices once every 2 stories (每2層搭接一次), and each story splices 50% of main bars.
 */
export function getColumnStorySpliceParity(story: string): 0 | 1 {
  const s = (story || '').trim().toUpperCase();
  const baseMatch = s.match(/^B(\d+)/);
  if (baseMatch) {
    // B1F is directly below 1F -> index 0 (even parity = 1); B2F -> index -1 (odd parity = 0)
    const bNum = parseInt(baseMatch[1], 10);
    return bNum % 2 === 1 ? 1 : 0;
  }
  const numMatch = s.match(/(\d+)/);
  if (numMatch) {
    const floorNum = parseInt(numMatch[1], 10);
    return floorNum % 2 === 1 ? 0 : 1;
  }
  return 0;
}

/**
 * Compute Taiwan RC standard column elevation lap splice geometry & 5-zone hoop distribution
 * in real physical coordinates (cm, Y measured UPWARD from column bottom face y = 0 to top y = Hn).
 *
 * Rules (Taiwan 112 Concrete Code §18.4.4.3 / §25.5.2 / §25.5.4 & RC standard details):
 * - Lap splice zone (`柱筋搭接範圍`): central `Hn/2` (`[Hn/4 .. 3*Hn/4]`), with `搭接長度` centered at `Hn/2`.
 * - Every 2 stories per bar (`每2層搭接一次`): on each floor, 50% of bars (alternating by floor parity)
 *   splice at `Hn/2` with a 1:6 inward crank (`0 TYP` contact lap), while the other 50% pass straight through.
 * - Transverse hoops are dense (`s_end`) in both end confinement zones (`lo`) AND across the lap splice length.
 */
export function computeColumnElevationLapSplicePlan(
  design: ColumnRebarDesignResult,
  params?: Pick<ConcreteDesignParams, 'fc' | 'fy'>
): ColumnElevationLapSplicePlan {
  const Hn = Math.max(40, design.lengthCm);
  const lo = Math.max(0, Math.min(Hn * 0.42, design.loCm));
  const db = design.mainBar.db;
  const fc = design.fc ?? params?.fc ?? 350;
  const fy = design.fy ?? params?.fy ?? 4200;
  const midStirrup = getColumnMidZoneStirrup(design);

  const uniqueXs = Array.from(
    new Set(design.barCoords.map((c) => Number(c.x.toFixed(1))))
  ).sort((a, b) => a - b);

  let minGapCm = design.b;
  for (let i = 1; i < uniqueXs.length; i++) {
    const gap = uniqueXs[i] - uniqueXs[i - 1];
    if (gap > 0.2 && gap < minGapCm) minGapCm = gap;
  }

  // Tight contact lap (`0 TYP`) offset inward toward column center, never colliding with adjacent bar
  const lapOffsetCm = Math.max(0.8, Math.min(minGapCm * 0.22, Math.max(1.15 * db, 2.4)));
  const crankHCm = Math.min(Hn * 0.08, Math.max(6 * lapOffsetCm, 10));

  // Central Hn/2 splice range: [Hn/4 .. 3*Hn/4]
  const spliceZoneBotYCm = Hn * 0.25;
  const spliceZoneTopYCm = Hn * 0.75;

  // Code Class B tension lap splice length (1.3 * ld, rounded up to 5 cm)
  const ldCm = calcTensionDevLengthCm(db, fc, fy, false);
  const lapLenCodeCm = Math.ceil((1.3 * ldCm) / 5) * 5;

  // Center lap strictly at Hn/2, keeping lap + top 1:6 crank cleanly inside [Hn/4 .. 3*Hn/4]
  const maxHalfLapInZone = Math.max(10, Hn * 0.25 - crankHCm - 3);
  const lapLenDrawCm = Math.min(lapLenCodeCm, maxHalfLapInZone * 2);
  const lapBotYCm = Hn * 0.5 - lapLenDrawCm * 0.5;
  const lapTopYCm = Hn * 0.5 + lapLenDrawCm * 0.5;
  const crankTopYCm = Math.min(Hn - 4, lapTopYCm + crankHCm);

  const storyParity = getColumnStorySpliceParity(design.story);
  const splicedBarCount = Math.max(1, Math.round(design.totalBars / 2));
  const lapHoopSpacingCm = Math.max(5, Math.min(design.stirrupSpacingEndCm, 10));
  const colCenterX = design.b / 2;

  const bars: ColumnElevationLapSpliceBar[] = uniqueXs.map((xCm, index) => {
    const inwardDir: 1 | -1 =
      xCm < colCenterX - 0.1
        ? 1
        : xCm > colCenterX + 0.1
        ? -1
        : index % 2 === 0
        ? 1
        : -1;
    const innerXCm = xCm + inwardDir * lapOffsetCm;
    const hasSplice = uniqueXs.length <= 1 ? true : index % 2 === storyParity;
    return {
      index,
      xCm,
      hasSplice,
      innerXCm,
      inwardDir,
      crankTopYCm,
      lapTopYCm,
      lapBotYCm,
    };
  });

  // 5-zone hoops (cm UP from column bottom face y = 0):
  // 1) Bottom lo dense (sEnd, starting 5 cm from slab face)
  // 2) Lower transition (sMid)
  // 3) Central lap splice zone [lapBotYCm .. lapTopYCm] dense (lapHoopSpacingCm)
  // 4) Upper transition (sMid)
  // 5) Top lo dense (sEnd, ending 5 cm below beam soffit)
  const sEnd = Math.max(4, design.stirrupSpacingEndCm);
  const sMid = Math.max(sEnd, midStirrup.spacingCm);
  const sLap = Math.max(4, lapHoopSpacingCm);
  const rawHoops: number[] = [];

  for (let y = 5; y <= lo + 1e-3; y += sEnd) rawHoops.push(y);
  for (let y = lo + sMid; y < lapBotYCm - sLap * 0.45; y += sMid) rawHoops.push(y);
  for (let y = lapBotYCm; y <= lapTopYCm + 1e-3; y += sLap) {
    if (y > lo + sEnd * 0.35 && y < Hn - lo - sEnd * 0.35) {
      rawHoops.push(y);
    }
  }
  for (let y = lapTopYCm + sMid; y < Hn - lo - sEnd * 0.45; y += sMid) rawHoops.push(y);
  for (let y = Hn - 5; y >= Hn - lo - 1e-3; y -= sEnd) rawHoops.push(y);

  rawHoops.sort((a, b) => a - b);
  const minHoopGap = Math.min(sEnd, sLap) * 0.4;
  const hoopYsCm: number[] = [];
  for (const y of rawHoops) {
    if (y < 2 || y > Hn - 2) continue;
    if (hoopYsCm.length === 0 || y - hoopYsCm[hoopYsCm.length - 1] >= minHoopGap) {
      hoopYsCm.push(Number(y.toFixed(2)));
    }
  }

  return {
    storyParity,
    lapLenCodeCm,
    lapLenDrawCm,
    spliceZoneBotYCm,
    spliceZoneTopYCm,
    lapBotYCm,
    lapTopYCm,
    splicedBarCount,
    lapHoopSpacingCm,
    bars,
    hoopYsCm,
  };
}

export type RebarDesignResult = BeamRebarDesignResult | ColumnRebarDesignResult;

const KN_TO_KGF = 101.97162;
const KNM_TO_KGFCM = 10197.162;

export function getRebarSpec(size: string): RebarSpec {
  return CNS_REBAR_TABLE.find((r) => r.size === size) || CNS_REBAR_TABLE[5]; // default #8
}

export function getRebarSpecByName(name: string): RebarSpec {
  const cleaned = (name || '').trim().toUpperCase();
  const exact = CNS_REBAR_TABLE.find(
    (r) => r.size.toUpperCase() === cleaned || r.metricName.toUpperCase() === cleaned
  );
  if (exact) return exact;
  const numMatch = cleaned.match(/(\d+)/);
  if (numMatch) {
    const num = parseInt(numMatch[1], 10);
    if (cleaned.startsWith('D')) {
      // Closest diameter in mm
      let best = CNS_REBAR_TABLE[3];
      let bestDiff = Infinity;
      for (const spec of CNS_REBAR_TABLE) {
        const diff = Math.abs(spec.db * 10 - num);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = spec;
        }
      }
      return best;
    }
    const byImperial = CNS_REBAR_TABLE.find((r) => r.size === `#${num}`);
    if (byImperial) return byImperial;
  }
  return CNS_REBAR_TABLE[3]; // default #6 (D19)
}

export function computeBeta1(fcKgfCm2: number): number {
  if (fcKgfCm2 <= 280) return 0.85;
  return Math.max(0.65, Number((0.85 - 0.05 * ((fcKgfCm2 - 280) / 70)).toFixed(3)));
}

/**
 * Extract actual section dimensions in cm:
 * - b = Local y section width B = Size[1] (frame.width)
 * - h = Local z section depth H = Size[0] (frame.depth)
 * Always prioritizes exact numeric frame.width / frame.depth parsed from Midas SectionTable / ETABS
 * so section names like "C80x50 (50×80)" never accidentally invert B and H.
 */
export function getActualMemberSectionCm(frame: FrameDef): { b: number; h: number } {
  const rawB = Number.isFinite(frame.width) ? Math.round(frame.width * 100) : 0;
  const rawH = Number.isFinite(frame.depth) ? Math.round(frame.depth * 100) : 0;
  if (rawB >= 15 && rawB <= 400 && rawH >= 15 && rawH <= 400) {
    return { b: rawB, h: rawH };
  }

  const secStr = (frame.section || '').trim();
  const parenMatch = secStr.match(/\((\d{2,3})\s*[xX×*]\s*(\d{2,3})\)/);
  const rcMatch = parenMatch || secStr.match(/(?:^|[^0-9])(\d{2,3})\s*[xX×*]\s*(\d{2,3})(?:[^0-9]|$)/);
  if (rcMatch) {
    const bVal = Number(rcMatch[1]);
    const hVal = Number(rcMatch[2]);
    if (bVal >= 15 && bVal <= 400 && hVal >= 15 && hVal <= 400) {
      return { b: Math.round(bVal), h: Math.round(hVal) };
    }
  }

  if (frame.type === 'column') {
    const dim = Math.max(50, Math.round(Math.max(rawB, rawH) / 5) * 5);
    return { b: dim, h: dim };
  }
  const b = rawB >= 20 ? rawB : Math.max(35, Math.round(rawB / 5) * 5);
  const h = rawH >= 25 ? rawH : Math.max(60, Math.round(rawH / 5) * 5);
  return { b, h };
}

/**
 * Compute a column's actual width (cm) projected along a beam/elevation plan unit vector (ux, uy),
 * following Midas Gen local-axis orientation (at Beta=0°: H=Size[0] along Global X, B=Size[1] along Global Y,
 * rotated CCW by betaAngleDeg about +Z).
 */
export function getColumnWidthAlongAxisCm(colFrame: FrameDef, ux: number, uy: number): number {
  const { b: bLocalY, h: hLocalZ } = getActualMemberSectionCm(colFrame);
  const projected = projectColumnWidthAlongPlanDir(
    bLocalY,
    hLocalZ,
    colFrame.betaAngleDeg ?? 0,
    ux,
    uy
  );
  return Math.max(25, Math.round(projected));
}

/**
 * Infers realistic RC section width b (cm) and depth h (cm) from FrameDef.
 * Supports RC naming like "G50x80", "C85x85", "80x100", or maps steel/generic sections to equivalent RC dimensions.
 */
export function inferConcreteSectionCm(frame: FrameDef, params: ConcreteDesignParams): { b: number; h: number } {
  if (params.overrideB && params.overrideH && params.overrideB >= 20 && params.overrideH >= 20) {
    return { b: Math.round(params.overrideB), h: Math.round(params.overrideH) };
  }

  return getActualMemberSectionCm(frame);
}

export const DEFAULT_MAX_AGG_SIZE_CM = 1.9; // 台灣一般建築常用 3/4" (六分石) 粗粒料
export const BEAM_MIN_LAYER_CLEAR_SPACING_CM = 2.5; // 規範 25.2.2 層間最小淨間距 2.5 cm

export function getMaxAggSizeCm(params?: Pick<ConcreteDesignParams, 'maxAggSizeCm'>): number {
  const v = params?.maxAggSizeCm;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : DEFAULT_MAX_AGG_SIZE_CM;
}

/**
 * 規範 25.2.1：同層之水平非預力鋼筋間之淨間距 >= max(2.5 cm, db, (4/3) d_agg).
 */
export function calcBeamMinHorizontalClearSpacingCm(
  mainDbCm: number,
  maxAggSizeCm = DEFAULT_MAX_AGG_SIZE_CM
): number {
  return Number(Math.max(2.5, mainDbCm, (4 / 3) * maxAggSizeCm).toFixed(3));
}

/**
 * 規範 25.2.2：水平兩層以上鋼筋之層間淨間距至少為 2.5 cm → 中心距 = (db1 + db2)/2 + 2.5 cm.
 */
export function calcBeamLayerCtcSpacingCm(dbLayer1Cm: number, dbLayer2Cm = dbLayer1Cm): number {
  return Number(((dbLayer1Cm + dbLayer2Cm) / 2 + BEAM_MIN_LAYER_CLEAR_SPACING_CM).toFixed(3));
}

/**
 * 規範 25.2.3：柱縱向鋼筋間之淨距 >= max(4.0 cm, 1.5 db, (4/3) d_agg).
 */
export function calcColumnMinClearSpacingCm(
  mainDbCm: number,
  maxAggSizeCm = DEFAULT_MAX_AGG_SIZE_CM
): number {
  return Number(Math.max(4.0, 1.5 * mainDbCm, (4 / 3) * maxAggSizeCm).toFixed(3));
}

/**
 * Effective clear width inside stirrup bends available for longitudinal bars (cm):
 *   W_eff = faceWidth - 2 * (cover + d_st + δ_bend)
 * where δ_bend = (1 - 1/√2) * max(0, r_i - d_b/2) accounts for §25.3.2 stirrup corner bend radius r_i.
 */
export function calcEffectiveRowClearWidthCm(
  faceWidthCm: number,
  coverCm: number,
  stirrupDbCm: number,
  mainDbCm: number
): number {
  const bendInset = calcStirrupCornerBarInsetCm(stirrupDbCm, mainDbCm);
  return Number((faceWidthCm - 2 * (coverCm + stirrupDbCm + bendInset)).toFixed(3));
}

/**
 * Actual edge-to-edge horizontal clear spacing (cm) between `barCount` evenly spaced bars of
 * diameter `mainDbCm` inside a section face of width `faceWidthCm`, including §25.3.2 stirrup bend inset.
 */
export function calcRowClearSpacingCm(
  faceWidthCm: number,
  coverCm: number,
  stirrupDbCm: number,
  mainDbCm: number,
  barCount: number
): number {
  const n = Math.round(barCount);
  if (n <= 1) return Infinity;
  const availWidth = calcEffectiveRowClearWidthCm(faceWidthCm, coverCm, stirrupDbCm, mainDbCm);
  return Number(((availWidth - n * mainDbCm) / (n - 1)).toFixed(3));
}

/**
 * Maximum number of longitudinal bars of diameter `mainDb` that fit in ONE horizontal row of a beam
 * of width `bCm` while satisfying 規範 25.2.1 (s_clear >= max(2.5 cm, db, (4/3) d_agg)) and §25.3.2 bend inset.
 */
export function calcMaxBarsPerRow(
  bCm: number,
  coverCm: number,
  stirrupDb: number,
  mainDb: number,
  maxAggSizeCm = DEFAULT_MAX_AGG_SIZE_CM
): number {
  const clearSpacingMin = calcBeamMinHorizontalClearSpacingCm(mainDb, maxAggSizeCm);
  const availWidth = calcEffectiveRowClearWidthCm(bCm, coverCm, stirrupDb, mainDb);
  if (availWidth <= mainDb) return 2;
  return Math.max(2, Math.floor((availWidth + clearSpacingMin + 1e-6) / (mainDb + clearSpacingMin)));
}

/**
 * Split beam longitudinal bars into [Layer 1, Layer 2] per 規範 25.2.1 & 25.2.2:
 * - Preserves an explicit Midas Layer 2 when Layer 1 already fits within `maxPerRow`.
 * - Whenever Layer 1 exceeds `maxPerRow` (一排排不下), automatically moves excess bars into Layer 2
 *   symmetrically (keeping >= 2 bars in Layer 2 whenever total allows and Layer 2 <= Layer 1).
 */
export function splitBeamBarsIntoLayers(
  l1OrTotal: number,
  maxPerRow: number,
  explicitL2 = 0
): [number, number] {
  const safeMax = Math.max(2, Math.floor(maxPerRow));
  const rawL1 = Math.max(2, Math.round(l1OrTotal));
  const rawL2 = Math.max(0, Math.round(explicitL2));

  if (rawL2 > 0) {
    if (rawL1 <= safeMax) {
      return [rawL1, rawL2];
    }
    const overflow = rawL1 - safeMax;
    return [safeMax, rawL2 + overflow];
  }

  if (rawL1 <= safeMax) {
    return [rawL1, 0];
  }

  // Overflow to 2nd row: prefer at least 2 symmetric bars on Layer 2 while keeping Layer 1 >= Layer 2
  const minLayer2 = rawL1 - safeMax;
  if (minLayer2 === 1 && rawL1 >= 4) {
    const symL1 = rawL1 - 2;
    if (symL1 >= 2 && symL1 <= safeMax) {
      return [symL1, 2];
    }
  }
  return [safeMax, minLayer2];
}

/**
 * 規範 25.2.2：「上層鋼筋應直接配置於下層鋼筋之上」。
 * Picks `layer2Count` X coordinates symmetrically (outside-in) directly from `layer1Xs` so every
 * Layer-2 bar sits strictly aligned vertically with a Layer-1 bar.
 */
export function pickAlignedLayer2Xs(layer1Xs: number[], layer2Count: number): number[] {
  const n2 = Math.round(layer2Count);
  const n1 = layer1Xs.length;
  if (n2 <= 0 || n1 <= 0) return [];
  if (n2 >= n1) {
    if (n2 === n1) return [...layer1Xs];
    // Extreme congestion fallback (n2 > n1): distribute across the same outer bounds
    const xStart = layer1Xs[0];
    const xEnd = layer1Xs[n1 - 1];
    return Array.from({ length: n2 }, (_, i) => xStart + ((xEnd - xStart) * i) / (n2 - 1));
  }
  if (n2 === 1) {
    // 單支第 2 排主筋實務上靠旁配置於外側角隅主筋正上／下方，便於綁紮於側邊箍筋
    return [layer1Xs[0]];
  }

  const pickedIndices: number[] = [];
  const pairs = Math.floor(n2 / 2);
  for (let k = 0; k < pairs; k++) {
    pickedIndices.push(k);
    pickedIndices.push(n1 - 1 - k);
  }
  if (n2 % 2 === 1) {
    // Pick the center-most unused index
    const mid = Math.floor(n1 / 2);
    if (!pickedIndices.includes(mid)) {
      pickedIndices.push(mid);
    } else {
      for (let d = 1; d < n1; d++) {
        if (mid - d >= 0 && !pickedIndices.includes(mid - d)) {
          pickedIndices.push(mid - d);
          break;
        }
        if (mid + d < n1 && !pickedIndices.includes(mid + d)) {
          pickedIndices.push(mid + d);
          break;
        }
      }
    }
  }
  pickedIndices.sort((a, b) => a - b);
  return pickedIndices.map((idx) => layer1Xs[idx]);
}

/**
 * In a beam 2h confinement zone (§18.6.4.2), whenever one face's Layer-1 bars require more interior
 * vertical crossties than the opposite face has interior Layer-1 bars to anchor onto (e.g., Top 6-D25
 * vs Bottom 3-D25 where Bottom only has 1 interior bar while 6-D25 needs 2 crossties), shift the
 * minimum number of excess bars from Layer 1 down to Layer 2 (靠旁, keeping Layer 2 <= Layer 1)
 * so every required vertical crosstie cleanly engages real longitudinal bars at BOTH top and bottom.
 */
export function balanceBeamZoneLayersForCrosstieSupport(
  zone: BeamZoneRebar,
  b: number,
  cover: number,
  stirrupDb: number,
  dOuter: number,
  fc: number,
  fy: number
): BeamZoneRebar {
  const shiftSideToMatchOpp = (
    curLayers: [number, number],
    curDb: number,
    oppL1Count: number
  ): [number, number] => {
    const [curL1, curL2] = curLayers;
    const oppInterior = Math.max(0, Math.round(oppL1Count) - 2);
    const curEval = evaluateRowLateralSupport({
      faceWidthCm: b,
      coverCm: cover,
      stirrupDbCm: stirrupDb,
      mainDbCm: curDb,
      barCount: curL1,
    });
    if (curEval.minRequiredInteriorTies <= oppInterior) {
      return curLayers;
    }

    // Try shifting the minimum number of bars (1, 2, ...) from Layer 1 to Layer 2 (靠旁)
    for (let shift = 1; shift <= curL1 - 2; shift++) {
      const nextL1 = curL1 - shift;
      const nextL2 = curL2 + shift;
      if (nextL2 > nextL1) break; // keep §25.2.2 alignment (Layer 2 <= Layer 1)
      const nextEval = evaluateRowLateralSupport({
        faceWidthCm: b,
        coverCm: cover,
        stirrupDbCm: stirrupDb,
        mainDbCm: curDb,
        barCount: nextL1,
      });
      if (nextEval.minRequiredInteriorTies <= oppInterior) {
        return [nextL1, nextL2];
      }
    }
    return curLayers;
  };

  let nextTopLayers: [number, number] = [...zone.topLayers];
  let nextBotLayers: [number, number] = [...zone.botLayers];

  if (nextTopLayers[0] >= nextBotLayers[0]) {
    nextTopLayers = shiftSideToMatchOpp(nextTopLayers, zone.topBar.db, nextBotLayers[0]);
    nextBotLayers = shiftSideToMatchOpp(nextBotLayers, zone.botBar.db, nextTopLayers[0]);
  } else {
    nextBotLayers = shiftSideToMatchOpp(nextBotLayers, zone.botBar.db, nextTopLayers[0]);
    nextTopLayers = shiftSideToMatchOpp(nextTopLayers, zone.topBar.db, nextBotLayers[0]);
  }

  if (
    nextTopLayers[0] === zone.topLayers[0] &&
    nextTopLayers[1] === zone.topLayers[1] &&
    nextBotLayers[0] === zone.botLayers[0] &&
    nextBotLayers[1] === zone.botLayers[1]
  ) {
    return zone;
  }

  const nextTopBar2 = nextTopLayers[1] > 0 ? zone.topBar2 || zone.topBar : zone.topBar2;
  const nextBotBar2 = nextBotLayers[1] > 0 ? zone.botBar2 || zone.botBar : zone.botBar2;
  const dEffTop = calcBeamCentroidEffectiveDepth(dOuter, nextTopLayers, zone.topBar, nextTopBar2);
  const dEffBot = calcBeamCentroidEffectiveDepth(dOuter, nextBotLayers, zone.botBar, nextBotBar2);

  return {
    ...zone,
    topLayers: nextTopLayers,
    topBar2: nextTopBar2,
    botLayers: nextBotLayers,
    botBar2: nextBotBar2,
    phiMnTopKnm: calcPhiMnKnm(zone.topProvided, b, dEffTop, fc, fy),
    phiMnBotKnm: calcPhiMnKnm(zone.botProvided, b, dEffBot, fc, fy),
  };
}

function calcBeamCentroidEffectiveDepth(
  dOuter: number,
  layers: [number, number],
  bar1: RebarSpec,
  bar2?: RebarSpec
): number {
  if (layers[1] <= 0) return dOuter;
  const spec2 = bar2 || bar1;
  const as1 = layers[0] * bar1.area;
  const as2 = layers[1] * spec2.area;
  const layerCtc = calcBeamLayerCtcSpacingCm(bar1.db, spec2.db);
  const centroidShift = (as2 * layerCtc) / Math.max(as1 + as2, 1e-6);
  return Number(Math.max(dOuter * 0.5, dOuter - centroidShift).toFixed(2));
}

interface BeamSpacingAudit {
  minHorizClearCm: number;
  reqHorizClearCm: number;
  horizPassed: boolean;
  hasTwoLayers: boolean;
  layerClearCm: number;
  allLayersAligned: boolean;
  maxPerRowSample: number;
}

function evaluateBeamSectionBarSpacing(
  b: number,
  cover: number,
  stirrupDb: number,
  zones: { left: BeamZoneRebar; mid: BeamZoneRebar; right: BeamZoneRebar },
  maxAggSizeCm: number
): BeamSpacingAudit {
  let minMargin = Infinity;
  let govActual = Infinity;
  let govReq = calcBeamMinHorizontalClearSpacingCm(zones.left.topBar.db, maxAggSizeCm);
  let horizPassed = true;
  let hasTwoLayers = false;
  let allLayersAligned = true;

  const inspectSide = (layers: [number, number], bar1: RebarSpec, bar2?: RebarSpec) => {
    const n1 = layers[0];
    const n2 = layers[1];
    const req1 = calcBeamMinHorizontalClearSpacingCm(bar1.db, maxAggSizeCm);
    const clear1 = calcRowClearSpacingCm(b, cover, stirrupDb, bar1.db, n1);
    const margin1 = clear1 - req1;
    if (clear1 < req1 - 0.02) horizPassed = false;
    if (margin1 < minMargin) {
      minMargin = margin1;
      govActual = clear1;
      govReq = req1;
    }

    if (n2 > 0) {
      hasTwoLayers = true;
      if (n2 > n1) allLayersAligned = false;
      const spec2 = bar2 || bar1;
      const req2 = calcBeamMinHorizontalClearSpacingCm(spec2.db, maxAggSizeCm);
      // Compute actual horizontal clear spacing on Layer 2 using its §25.2.2 aligned X coordinates (incl. §25.3.2 bend inset)
      const bendInset1 = calcStirrupCornerBarInsetCm(stirrupDb, bar1.db);
      const xStart = cover + stirrupDb + bendInset1 + bar1.db / 2;
      const xEnd = b - xStart;
      const l1Xs =
        n1 <= 1
          ? [b / 2]
          : Array.from({ length: n1 }, (_, i) => xStart + ((xEnd - xStart) * i) / (n1 - 1));
      const l2Xs = pickAlignedLayer2Xs(l1Xs, n2);
      if (l2Xs.length >= 2) {
        let minL2Clear = Infinity;
        for (let i = 0; i < l2Xs.length - 1; i++) {
          const c = l2Xs[i + 1] - l2Xs[i] - spec2.db;
          if (c < minL2Clear) minL2Clear = c;
        }
        const margin2 = minL2Clear - req2;
        if (minL2Clear < req2 - 0.02) horizPassed = false;
        if (margin2 < minMargin) {
          minMargin = margin2;
          govActual = Number(minL2Clear.toFixed(3));
          govReq = req2;
        }
      }
    }
  };

  for (const z of [zones.left, zones.mid, zones.right]) {
    inspectSide(z.topLayers, z.topBar, z.topBar2);
    inspectSide(z.botLayers, z.botBar, z.botBar2);
  }

  return {
    minHorizClearCm: Number((Number.isFinite(govActual) ? govActual : 0).toFixed(2)),
    reqHorizClearCm: Number(govReq.toFixed(2)),
    horizPassed,
    hasTwoLayers,
    layerClearCm: BEAM_MIN_LAYER_CLEAR_SPACING_CM,
    allLayersAligned,
    maxPerRowSample: calcMaxBarsPerRow(b, cover, stirrupDb, zones.left.topBar.db, maxAggSizeCm),
  };
}

function calcFlexuralAsReq(muKnm: number, b: number, d: number, fc: number, fy: number): number {
  const muKgfCm = Math.abs(muKnm) * KNM_TO_KGFCM;
  if (muKgfCm < 1e-3) return 0;
  const phi = 0.9;
  const rn = muKgfCm / (phi * b * d * d);
  const maxRn = 0.85 * fc * 0.48; // guard against under-sized section sqrt negative
  const effectiveRn = Math.min(rn, maxRn);
  const term = Math.max(0.02, 1 - (2 * effectiveRn) / (0.85 * fc));
  const rho = ((0.85 * fc) / fy) * (1 - Math.sqrt(term));
  return rho * b * d;
}

export interface BeamZoneLateralSupportResult {
  top: RowLateralSupportEval;
  bot: RowLateralSupportEval;
  minRequiredLegs: number;
  maxUnsupportedClearCm: number;
  passed: boolean;
}

/**
 * Evaluates Taiwan 112 Concrete Code §18.6.4.2 lateral support requirements within the 2h beam end zone:
 * - Every corner and alternate longitudinal bar must be laterally supported by a closed hoop corner
 *   (included angle <= 135°) or a crosstie hook.
 * - Clear distance from any unsupported longitudinal bar to a laterally supported bar <= 15.0 cm.
 */
export function evaluateBeamZoneLateralSupport(
  b: number,
  cover: number,
  stirrupDb: number,
  zone: BeamZoneRebar,
  providedLegs?: number
): BeamZoneLateralSupportResult {
  const top = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: cover,
    stirrupDbCm: stirrupDb,
    mainDbCm: zone.topBar.db,
    barCount: zone.topLayers[0],
    providedLegs,
  });
  const bot = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: cover,
    stirrupDbCm: stirrupDb,
    mainDbCm: zone.botBar.db,
    barCount: zone.botLayers[0],
    providedLegs,
  });
  return {
    top,
    bot,
    minRequiredLegs: Math.max(2, top.minRequiredLegs, bot.minRequiredLegs),
    maxUnsupportedClearCm: Number(
      Math.max(top.maxUnsupportedClearDistCm, bot.maxUnsupportedClearDistCm).toFixed(1)
    ),
    passed: top.passed && bot.passed,
  };
}

function calcPhiMnKnm(asCm2: number, b: number, d: number, fc: number, fy: number): number {
  if (asCm2 <= 0) return 0;
  const a = (asCm2 * fy) / (0.85 * fc * b);
  const phiMnKgfCm = 0.9 * asCm2 * fy * Math.max(d - a / 2, 0.2 * d);
  return Number((phiMnKgfCm / KNM_TO_KGFCM).toFixed(1));
}

export interface BeamDesignSpanOptions {
  /** Override clear span Ln (cm) computed between actual column faces */
  clearSpanCm?: number;
  /** Original center-to-center distance between supports (cm) */
  centerToCenterCm?: number;
  /** Actual left support column width along beam axis (cm) */
  leftColWidthCm?: number;
  /** Actual right support column width along beam axis (cm) */
  rightColWidthCm?: number;
  /** Crossing structural grid axis ID at left support column (e.g. 'X1', 'Y2', 'Y1/Y5') */
  leftColAxisLabel?: string | null;
  /** Crossing structural grid axis ID at right support column (e.g. 'X2', 'Y3') */
  rightColAxisLabel?: string | null;
  /** Optional custom display label (e.g. merged bay label) */
  labelOverride?: string;
  /** Optional merged constituent frame IDs / labels */
  mergedFrameIds?: string[];
  mergedLabels?: string[];
  /** Secondary beam intersection offsets from left column face (cm) */
  secondaryBeamOffsetsCm?: number[];
  /** Optional merged bay envelope moments (kN·m) */
  momentsOverride?: {
    leftNeg: number;
    leftPos: number;
    midNeg: number;
    midPos: number;
    rightNeg: number;
    rightPos: number;
  };
  /** Optional governing end & mid-span shears (kN) for merged bay */
  vuEndOverrideKn?: number;
  vuMidOverrideKn?: number;
  /** Optional merged ETABS ACI concrete beam design summary/envelope */
  etabsBeamOverride?: EtabsBeamDesignRecord;
}

/**
 * Designs RC Beam longitudinal & transverse reinforcement per Taiwan
 * 《建築物混凝土結構設計規範》 (112年修訂版 / ACI 318-19 SMRF).
 */
export function designConcreteBeam(
  frame: FrameDef,
  force: FrameForceResult,
  rawParams: ConcreteDesignParams,
  spanOptions?: BeamDesignSpanOptions
): BeamRebarDesignResult {
  const params = resolveFrameConcreteParams(frame, rawParams);
  const { b, h } = inferConcreteSectionCm(frame, params);
  const mainBar = getRebarSpec(params.preferredBeamBar);
  const stirrupBar = getRebarSpec(params.preferredStirrup);
  const beta1 = computeBeta1(params.fc);
  const d = Number((h - params.cover - stirrupBar.db - mainBar.db / 2).toFixed(2));
  const rawCenterToCenterCm = spanOptions?.centerToCenterCm ?? Math.round(frame.length * 100);
  const lengthCm =
    spanOptions?.clearSpanCm && spanOptions.clearSpanCm > 0
      ? Math.max(50, Math.round(spanOptions.clearSpanCm))
      : rawCenterToCenterCm;

  // 規範 9.6.1.2 最小鋼筋比 (kgf/cm^2)
  const rhoMin = Math.max((0.8 * Math.sqrt(params.fc)) / params.fy, 14 / params.fy);
  // 規範 18.6.3.1 耐震梁最大鋼筋比 (SMRF <= 0.025 & tension-controlled)
  const rhoTensionCtrl = 0.85 * beta1 * (params.fc / params.fy) * (0.003 / (0.003 + 0.005));
  const rhoMax = Math.min(params.seismicClass === 'SMRF' ? 0.025 : 0.03, rhoTensionCtrl);
  const asMin = rhoMin * b * d;
  const maxAggSizeCm = getMaxAggSizeCm(params);
  const maxPerRow = calcMaxBarsPerRow(b, params.cover, stirrupBar.db, mainBar.db, maxAggSizeCm);

  const etabsBeam: EtabsBeamDesignRecord | undefined =
    spanOptions?.etabsBeamOverride ??
    (frame.etabsDesign?.kind === 'beam' ? frame.etabsDesign : undefined);

  // Extract Left / Mid / Right design moments from ETABS/Midas stations (or merged column-to-column bay envelope)
  const stations = force.stations;
  const stL = stations[0];
  const stR = stations[stations.length - 1];
  const stM = stations[Math.floor(stations.length / 2)];
  const mLeftNegSta = stL ? Math.max(Math.abs(stL.m3Neg ?? stL.m3), Math.abs(stL.m3)) : Math.abs(force.maxM3);
  const mLeftPosSta = stL ? Math.max(0, stL.m3Pos ?? (stL.m3 > 0 ? stL.m3 : 0)) : 0;
  const mRightNegSta = stR ? Math.max(Math.abs(stR.m3Neg ?? stR.m3), Math.abs(stR.m3)) : Math.abs(force.maxM3);
  const mRightPosSta = stR ? Math.max(0, stR.m3Pos ?? (stR.m3 > 0 ? stR.m3 : 0)) : 0;
  const mMidPosSta = stM ? Math.max(stM.m3Pos ?? 0, Math.abs(stM.m3)) : Math.abs(force.maxM3) * 0.52;
  const mMidNegSta = stM ? Math.abs(Math.min(0, stM.m3Neg ?? stM.m3)) : 0;

  // Under reversible seismic loading, ends experience both negative (hogging) & positive (sagging) moments
  const leftNeg = Math.max(
    spanOptions?.momentsOverride
      ? spanOptions.momentsOverride.leftNeg
      : Math.max(mLeftNegSta, Math.abs(force.maxM3) * 0.85),
    etabsBeam?.muNegIKnm ?? 0
  );
  const leftPos = Math.max(
    spanOptions?.momentsOverride
      ? spanOptions.momentsOverride.leftPos
      : Math.max(mLeftPosSta, leftNeg * 0.5, mMidPosSta * 0.45),
    etabsBeam?.muPosIKnm ?? 0
  );
  const rightNeg = Math.max(
    spanOptions?.momentsOverride
      ? spanOptions.momentsOverride.rightNeg
      : Math.max(mRightNegSta, Math.abs(force.maxM3) * 0.85),
    etabsBeam?.muNegJKnm ?? 0
  );
  const rightPos = Math.max(
    spanOptions?.momentsOverride
      ? spanOptions.momentsOverride.rightPos
      : Math.max(mRightPosSta, rightNeg * 0.5, mMidPosSta * 0.45),
    etabsBeam?.muPosJKnm ?? 0
  );
  const midPos = Math.max(
    spanOptions?.momentsOverride
      ? spanOptions.momentsOverride.midPos
      : Math.max(mMidPosSta, Math.abs(force.maxM3) * 0.55),
    etabsBeam?.muPosMKnm ?? 0
  );
  const midNeg = Math.max(
    spanOptions?.momentsOverride
      ? spanOptions.momentsOverride.midNeg
      : Math.max(mMidNegSta, Math.max(leftNeg, rightNeg) * 0.25),
    etabsBeam?.muNegMKnm ?? 0
  );

  const rawTopLeft = Math.max(
    asMin,
    calcFlexuralAsReq(leftNeg, b, d, params.fc, params.fy),
    etabsBeam?.asTopICm2 ?? 0
  );
  const rawTopRight = Math.max(
    asMin,
    calcFlexuralAsReq(rightNeg, b, d, params.fc, params.fy),
    etabsBeam?.asTopJCm2 ?? 0
  );
  const rawBotMid = Math.max(
    asMin,
    calcFlexuralAsReq(midPos, b, d, params.fc, params.fy),
    etabsBeam?.asBotMCm2 ?? 0
  );
  const maxEndAs = Math.max(rawTopLeft, rawTopRight);

  // 規範 18.6.3.2 & RC05 大梁鋼筋配置參考圖：
  // - 梁端正彎矩強度 >= 負彎矩強度之 50% (SMRF) / 33% (IMRF)
  // - 任一斷面上下筋 >= 最大梁端鋼筋量之 25%
  // - RC05 上層連續貫通筋 >= -As/3 (左右兩端取大者)
  // - RC05 下層連續貫通筋 >= +As/2 (跨中正彎矩鋼筋之一半)
  const smrfMinRatio = params.seismicClass === 'SMRF' ? 0.5 : 0.33;
  const buildZone = (
    zoneName: string,
    muNeg: number,
    muPos: number,
    isEnd: boolean,
    etabsTopAs = 0,
    etabsBotAs = 0
  ): BeamZoneRebar => {
    const minTopContinuous = isEnd ? maxEndAs * 0.25 : maxEndAs / 3;
    let asTopReq = Math.max(
      asMin,
      calcFlexuralAsReq(muNeg, b, d, params.fc, params.fy),
      minTopContinuous,
      etabsTopAs
    );
    let asBotReq = Math.max(
      asMin,
      calcFlexuralAsReq(muPos, b, d, params.fc, params.fy),
      maxEndAs * 0.25,
      etabsBotAs
    );
    if (isEnd) {
      asBotReq = Math.max(asBotReq, asTopReq * smrfMinRatio, rawBotMid * 0.5);
    }

    const topCount = Math.max(2, Math.ceil(asTopReq / mainBar.area));
    const botCount = Math.max(2, Math.ceil(asBotReq / mainBar.area));
    const topProvided = Number((topCount * mainBar.area).toFixed(2));
    const botProvided = Number((botCount * mainBar.area).toFixed(2));
    const topLayers = splitBeamBarsIntoLayers(topCount, maxPerRow);
    const botLayers = splitBeamBarsIntoLayers(botCount, maxPerRow);
    const dEffTop = calcBeamCentroidEffectiveDepth(d, topLayers, mainBar);
    const dEffBot = calcBeamCentroidEffectiveDepth(d, botLayers, mainBar);

    return {
      zoneName,
      muNegKnm: Number(muNeg.toFixed(1)),
      muPosKnm: Number(muPos.toFixed(1)),
      asTopReq: Number(asTopReq.toFixed(2)),
      asBotReq: Number(asBotReq.toFixed(2)),
      topCount,
      topBar: mainBar,
      topLayers,
      topProvided,
      botCount,
      botBar: mainBar,
      botLayers,
      botProvided,
      phiMnTopKnm: calcPhiMnKnm(topProvided, b, dEffTop, params.fc, params.fy),
      phiMnBotKnm: calcPhiMnKnm(botProvided, b, dEffBot, params.fc, params.fy),
      rhoTop: Number((topProvided / (b * d)).toFixed(4)),
      rhoBot: Number((botProvided / (b * d)).toFixed(4)),
    };
  };

  // Plastic hinge confinement zone 2h strictly from column faces along column-to-column clear span Ln
  const endZoneLengthCm = computeBeamStirrupEndZoneCm({ lengthCm, h }, params, 'girder');
  const firstStirrupOffsetCm = 5;
  const fullSpanConfined = 2 * h >= lengthCm / 2;

  const rawLeft = buildZone('左端 (A-A)', leftNeg, leftPos, true, etabsBeam?.asTopICm2 ?? 0, etabsBeam?.asBotICm2 ?? 0);
  const rawMid = buildZone('跨中 (B-B)', midNeg, midPos, false, etabsBeam?.asTopMCm2 ?? 0, etabsBeam?.asBotMCm2 ?? 0);
  const rawRight = buildZone('右端 (C-C)', rightNeg, rightPos, true, etabsBeam?.asTopJCm2 ?? 0, etabsBeam?.asBotJCm2 ?? 0);

  // If a confined face needs more vertical crossties than the opposite face has interior bars,
  // shift the minimum excess bar(s) down to Layer 2 (靠旁) so every crosstie engages real bars.
  const left = balanceBeamZoneLayersForCrosstieSupport(
    rawLeft,
    b,
    params.cover,
    stirrupBar.db,
    d,
    params.fc,
    params.fy
  );
  const mid = fullSpanConfined
    ? balanceBeamZoneLayersForCrosstieSupport(
        rawMid,
        b,
        params.cover,
        stirrupBar.db,
        d,
        params.fc,
        params.fy
      )
    : rawMid;
  const right = balanceBeamZoneLayersForCrosstieSupport(
    rawRight,
    b,
    params.cover,
    stirrupBar.db,
    d,
    params.fc,
    params.fy
  );

  // Shear & Confinement Stirrups (規範 18.6.4 & 18.6.5) based on column-to-column clear span Ln
  const etabsEndVu = Math.max(etabsBeam?.vuIKn ?? 0, etabsBeam?.vuJKn ?? 0);
  const vuMaxKn = Math.max(
    spanOptions?.vuEndOverrideKn !== undefined
      ? Math.abs(spanOptions.vuEndOverrideKn)
      : Math.abs(force.maxV2),
    etabsEndVu
  );
  const vuKgf = vuMaxKn * KN_TO_KGF;
  const phiV = 0.75;
  // In SMRF end plastic hinge zone, Vc = 0 when seismic shear dominates
  const vcKgfFull = 0.53 * Math.sqrt(params.fc) * b * d;
  const vcEndKgf = params.seismicClass === 'SMRF' ? 0 : vcKgfFull;
  const vsReqKgf = Math.max(0, vuKgf / phiV - vcEndKgf);

  // Compute exact 2h-zone lateral support legs per 規範 18.6.4.2 (every corner & alternate bar supported, <= 135°, clear <= 15 cm)
  const leftLatReq = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, left);
  const rightLatReq = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, right);
  const midLatReq = fullSpanConfined
    ? evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, mid)
    : null;

  const stirrupLegsLeft = leftLatReq.minRequiredLegs;
  const stirrupLegsRight = rightLatReq.minRequiredLegs;
  const stirrupLegsMid = midLatReq ? midLatReq.minRequiredLegs : 2;
  const stirrupLegs = Math.max(2, stirrupLegsLeft, stirrupLegsRight);
  const leftLatEval = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, left, stirrupLegsLeft);
  const rightLatEval = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, right, stirrupLegsRight);
  const endMaxUnsupportedClearCm = Number(
    Math.max(leftLatEval.maxUnsupportedClearCm, rightLatEval.maxUnsupportedClearCm).toFixed(1)
  );
  const av = stirrupLegs * stirrupBar.area;
  const avMid = stirrupLegsMid * stirrupBar.area;

  // SMRF end zone max spacing s0 (規範 18.6.4.4): min(d/4, 6*db, 15cm), practical cap 10cm for SMRF
  // Also satisfy ETABS shear + torsion transverse rebar Av/s + 2At/s when present
  const sMaxEndCode =
    params.seismicClass === 'SMRF'
      ? Math.min(d / 4, 6 * mainBar.db, 15, 10)
      : Math.min(d / 4, 8 * mainBar.db, 15);
  const etabsVRebarEnd = Math.max(etabsBeam?.vRebarICm2PerCm ?? 0, etabsBeam?.vRebarJCm2PerCm ?? 0);
  const sReqEtabsEnd = etabsVRebarEnd > 0.001 ? av / etabsVRebarEnd : 25;
  const sReqEnd = Math.min(vsReqKgf > 1 ? (av * params.fyt * d) / vsReqKgf : 25, sReqEtabsEnd);
  const rawEndCm = Math.max(
    7.5,
    Math.min(Math.floor(Math.min(sMaxEndCode, sReqEnd) * 2) / 2, 15)
  );
  const codeAllowedSpacings =
    params.allowedStirrupSpacings !== undefined
      ? params.allowedStirrupSpacings
      : DEFAULT_ALLOWED_STIRRUP_SPACINGS_CM;
  const stirrupSpacingEndCm = snapConservativeStirrupSpacing(
    rawEndCm,
    codeAllowedSpacings
  );

  // Mid-span spacing <= d/2 (uses interior bay shear envelope + ETABS mid shear/torsion when present)
  const vuMidKn = Math.max(
    spanOptions?.vuMidOverrideKn !== undefined
      ? Math.max(Math.abs(spanOptions.vuMidOverrideKn), vuMaxKn * 0.55)
      : vuMaxKn * 0.55,
    etabsBeam?.vuMKn ?? 0
  );
  const vsMidReqKgf = Math.max(0, (vuMidKn * KN_TO_KGF) / phiV - vcKgfFull);
  const etabsVRebarMid = etabsBeam?.vRebarMCm2PerCm ?? 0;
  const sReqEtabsMid = etabsVRebarMid > 0.001 ? avMid / etabsVRebarMid : 25;
  const sReqMid = Math.min(vsMidReqKgf > 1 ? (avMid * params.fyt * d) / vsMidReqKgf : 25, sReqEtabsMid);
  const rawMidCm = Math.max(
    10,
    Math.min(Math.floor(Math.min(d / 2, 25, sReqMid)), 25)
  );
  const stirrupSpacingMidCm = snapConservativeStirrupSpacing(
    rawMidCm,
    codeAllowedSpacings
  );

  const vsProvEndKgf = (av * params.fyt * d) / stirrupSpacingEndCm;
  const phiVnEndKn = Number(((phiV * (vcEndKgf + vsProvEndKgf)) / KN_TO_KGF).toFixed(1));

  const maxRhoProvided = Math.max(left.rhoTop, left.rhoBot, mid.rhoBot, right.rhoTop, right.rhoBot);
  const minRhoProvided = Math.min(left.rhoTop, left.rhoBot, mid.rhoTop, mid.rhoBot, right.rhoTop, right.rhoBot);
  const maxMuNeg = Math.max(left.muNegKnm, right.muNegKnm);
  const minEndPhiMnNeg = Math.min(left.phiMnTopKnm, right.phiMnTopKnm);
  const spacingAudit = evaluateBeamSectionBarSpacing(
    b,
    params.cover,
    stirrupBar.db,
    { left, mid, right },
    maxAggSizeCm
  );

  const checks: CodeCheckItem[] = [
    {
      clause: '規範 9.6.1.2',
      title: '最小抗彎鋼筋比 ρmin',
      requirement: `ρ ≥ ${(rhoMin * 100).toFixed(2)}%`,
      provided: `${(minRhoProvided * 100).toFixed(2)}%`,
      passed: minRhoProvided >= rhoMin - 0.0001,
    },
    {
      clause: '規範 18.6.3.1',
      title: '耐震梁最大鋼筋比 ρmax',
      requirement: `ρ ≤ ${(rhoMax * 100).toFixed(2)}%`,
      provided: `${(maxRhoProvided * 100).toFixed(2)}%`,
      passed: maxRhoProvided <= rhoMax + 0.0005,
    },
    {
      clause: '規範 18.6.3.2',
      title: '梁端正負彎矩強度比',
      requirement: `M+ ≥ ${Math.round(smrfMinRatio * 100)}% M-`,
      provided: `${Math.round((left.phiMnBotKnm / Math.max(left.phiMnTopKnm, 1)) * 100)}%`,
      passed: left.phiMnBotKnm >= left.phiMnTopKnm * smrfMinRatio - 1,
    },
    {
      clause: '規範 22.2',
      title: '斷面抗彎設計強度 φMn',
      requirement: `φMn ≥ ${maxMuNeg.toFixed(1)} kN·m`,
      provided: `${minEndPhiMnNeg.toFixed(1)} kN·m`,
      passed: minEndPhiMnNeg >= maxMuNeg - 0.5,
    },
    {
      clause: '規範 25.2.1',
      title: '同層水平主筋最小淨間距 (≥max(2.5cm, db, 4/3dagg))',
      requirement: `≥ ${spacingAudit.reqHorizClearCm.toFixed(2)} cm（dagg=${maxAggSizeCm}cm，含§25.3.2彎折內縮，單排上限 ${spacingAudit.maxPerRowSample} 支）`,
      provided: `${spacingAudit.minHorizClearCm.toFixed(2)} cm${spacingAudit.hasTwoLayers ? '（單排排不下，已自動排第二排）' : '（單排配置）'}`,
      passed: spacingAudit.horizPassed,
    },
    {
      clause: '規範 25.2.2',
      title: '多層水平主筋對齊與層間淨間距',
      requirement: '上層直接配置於下層之上，層間淨間距 ≥ 2.50 cm',
      provided: spacingAudit.hasTwoLayers
        ? `雙排垂直對齊，層間淨間距 ${spacingAudit.layerClearCm.toFixed(2)} cm`
        : '單排配置（不適用雙層）',
      passed: !spacingAudit.hasTwoLayers || (spacingAudit.allLayersAligned && spacingAudit.layerClearCm >= 2.5),
    },
    {
      clause: '規範 18.6.4.4',
      title: '第一個閉合箍筋距支承構材面',
      requirement: 's_first ≤ 5.0 cm',
      provided: `${firstStirrupOffsetCm.toFixed(1)} cm（兩端支承面起算）`,
      passed: firstStirrupOffsetCm <= 5.0 + 1e-6,
    },
    {
      clause: '規範 18.6.4.2',
      title: '梁端 2h 內主筋橫向支撐與淨距 (≤135°/≤15cm)',
      requirement: '每隔一根主筋受閉合箍筋轉角(≤135°)或繫筋支撐，無支承淨距 ≤ 15.0 cm',
      provided:
        endMaxUnsupportedClearCm <= 0.05
          ? `左 ${stirrupLegsLeft} 肢／右 ${stirrupLegsRight} 肢（全數主筋受支撐）`
          : `左 ${stirrupLegsLeft} 肢／右 ${stirrupLegsRight} 肢（最大無支承淨距 ${endMaxUnsupportedClearCm.toFixed(1)} cm）`,
      passed: leftLatEval.passed && rightLatEval.passed,
    },
    {
      clause: '規範 18.6.4.4',
      title: '塑鉸區 (2h) 圍束箍筋間距',
      requirement: `s0 ≤ ${sMaxEndCode.toFixed(1)} cm (2h=${endZoneLengthCm}cm)`,
      provided: `${stirrupLegs}肢-${stirrupBar.size}@${stirrupSpacingEndCm}cm`,
      passed: stirrupSpacingEndCm <= sMaxEndCode + 0.01,
    },
    {
      clause: '規範 18.6.5',
      title: '抗剪設計強度 φVn',
      requirement: `φVn ≥ ${vuMaxKn.toFixed(1)} kN`,
      provided: `${phiVnEndKn.toFixed(1)} kN`,
      passed: phiVnEndKn >= vuMaxKn - 0.5,
    },
  ];

  const allPassed = checks.every((c) => c.passed);

  return {
    kind: 'beam',
    frameId: frame.id,
    label: spanOptions?.labelOverride || frame.label,
    story: frame.story,
    sectionLabel: `${b}×${h} cm`,
    b,
    h,
    fc: params.fc,
    fy: params.fy,
    fyt: params.fyt,
    lengthCm,
    clearSpanCm: lengthCm,
    centerToCenterCm: rawCenterToCenterCm,
    leftColWidthCm: spanOptions?.leftColWidthCm,
    rightColWidthCm: spanOptions?.rightColWidthCm,
    mergedFrameIds: spanOptions?.mergedFrameIds,
    mergedLabels: spanOptions?.mergedLabels,
    secondaryBeamOffsetsCm: spanOptions?.secondaryBeamOffsetsCm,
    d,
    beta1,
    rhoMin,
    rhoMax,
    zones: { left, mid, right },
    stirrupBar,
    stirrupLegs,
    stirrupLegsLeft,
    stirrupLegsMid,
    stirrupLegsRight,
    firstStirrupOffsetCm,
    endMaxUnsupportedClearCm,
    minBarClearSpacingCm: spacingAudit.minHorizClearCm,
    reqBarClearSpacingCm: spacingAudit.reqHorizClearCm,
    layerClearSpacingCm: spacingAudit.hasTwoLayers ? spacingAudit.layerClearCm : undefined,
    endZoneLengthCm,
    stirrupSpacingEndCm,
    stirrupSpacingMidCm,
    vuMaxKnm: Number(vuMaxKn.toFixed(1)),
    vcKn: Number((vcEndKgf / KN_TO_KGF).toFixed(1)),
    vsReqKn: Number((vsReqKgf / KN_TO_KGF).toFixed(1)),
    phiVnEndKn,
    checks,
    allPassed,
    rebarSummaryText: `上 ${left.topCount}-${mainBar.size} / 下 ${mid.botCount}-${mainBar.size} · 箍筋 ${stirrupLegs}肢-${stirrupBar.size}@${stirrupSpacingEndCm}/${stirrupSpacingMidCm}cm`,
  };
}

/**
 * Maximum number of longitudinal bars of diameter `mainDb` fitting along ONE outer face of a column
 * of width `faceWidthCm` satisfying 規範 25.2.3: s_clear >= max(4.0 cm, 1.5*db, (4/3)*d_agg).
 */
export function calcMaxColumnBarsPerFace(
  faceWidthCm: number,
  coverCm: number,
  stirrupDbCm: number,
  mainDbCm: number,
  maxAggSizeCm = DEFAULT_MAX_AGG_SIZE_CM
): number {
  const sMin = calcColumnMinClearSpacingCm(mainDbCm, maxAggSizeCm);
  const availWidth = calcEffectiveRowClearWidthCm(faceWidthCm, coverCm, stirrupDbCm, mainDbCm);
  if (availWidth <= mainDbCm) return 2;
  return Math.max(2, Math.floor((availWidth + sMin + 1e-6) / (mainDbCm + sMin)));
}

export interface ColumnBarSpacingLayout {
  barCoords: ColumnBarCoord[];
  nxOuter: number;
  nyOuter: number;
  outerBarCount: number;
  innerBarCount: number;
  minClearSpacingCm: number;
  reqClearSpacingCm: number;
  isTwoLayer: boolean;
  passed: boolean;
}

/**
 * Generates column longitudinal bar coordinates enforcing 規範 25.2.3:
 * - Minimum clear spacing between longitudinal bars >= max(4.0 cm, 1.5*db, (4/3)*d_agg).
 * - Whenever requested `nx` or `ny` cannot fit in a single outer perimeter row, automatically caps
 *   the outer row to `maxNxOuter` / `maxNyOuter` and places overflow bars on a symmetric inner 2nd row
 *   offset inward by `db + s_min` (aligned with outer bars per §25.2.2 when clearance allows).
 */
export function generateColumnBarCoordsWithSpacing(
  b: number,
  h: number,
  cover: number,
  stirrupDb: number,
  mainDb: number,
  nx: number,
  ny: number,
  maxAggSizeCm = DEFAULT_MAX_AGG_SIZE_CM
): ColumnBarSpacingLayout {
  const reqClear = calcColumnMinClearSpacingCm(mainDb, maxAggSizeCm);
  const minCtc = mainDb + reqClear;
  const maxNxOuter = calcMaxColumnBarsPerFace(b, cover, stirrupDb, mainDb, maxAggSizeCm);
  const maxNyOuter = calcMaxColumnBarsPerFace(h, cover, stirrupDb, mainDb, maxAggSizeCm);

  const safeNx = Math.max(2, Math.round(nx));
  const safeNy = Math.max(2, Math.round(ny));
  const targetTotal = 2 * safeNx + 2 * Math.max(0, safeNy - 2);

  const nxOuter = Math.min(safeNx, maxNxOuter);
  const nyOuter = Math.min(safeNy, maxNyOuter);

  const bendInset = calcStirrupCornerBarInsetCm(stirrupDb, mainDb);
  const offset = cover + stirrupDb + bendInset + mainDb / 2;
  const x0 = offset;
  const x1 = b - offset;
  const y0 = offset;
  const y1 = h - offset;

  const outerX = Array.from({ length: nxOuter }, (_, i) =>
    nxOuter > 1 ? x0 + ((x1 - x0) * i) / (nxOuter - 1) : b / 2
  );
  const outerY = Array.from({ length: nyOuter }, (_, j) =>
    nyOuter > 1 ? y0 + ((y1 - y0) * j) / (nyOuter - 1) : h / 2
  );

  const coords: ColumnBarCoord[] = [];
  // Outer bottom & top rows (layer = 1)
  for (const x of outerX) {
    coords.push({ x, y: y0, layer: 1 });
    coords.push({ x, y: y1, layer: 1 });
  }
  // Outer left & right intermediate vertical bars (layer = 1)
  for (let j = 1; j < nyOuter - 1; j++) {
    coords.push({ x: x0, y: outerY[j], layer: 1 });
    coords.push({ x: x1, y: outerY[j], layer: 1 });
  }

  const outerBarCount = coords.length;
  const overflow = Math.max(0, targetTotal - outerBarCount);

  if (overflow > 0) {
    const ix0 = Math.min(b / 2, x0 + minCtc);
    const ix1 = Math.max(b / 2, x1 - minCtc);
    const iy0 = Math.min(h / 2, y0 + minCtc);
    const iy1 = Math.max(h / 2, y1 - minCtc);

    // Helper: pick `count` symmetric coordinates along [lo, hi], snapping to aligned outer interior bars
    // whenever those interior bars stay strictly inside [lo - 0.1, hi + 0.1] (preserving §25.2.3 side clearance).
    const buildInnerFacePositions = (
      count: number,
      lo: number,
      hi: number,
      outerFaceCoords: number[]
    ): number[] => {
      if (count <= 0) return [];
      const mid = (lo + hi) / 2;
      if (hi <= lo + 0.25) return Array.from({ length: count }, () => mid);
      const safeOuterInterior = outerFaceCoords
        .slice(1, -1)
        .filter((v) => v >= lo - 0.1 && v <= hi + 0.1);
      if (safeOuterInterior.length >= count) {
        return pickAlignedLayer2Xs(safeOuterInterior, count);
      }
      if (count === 1) return [mid];
      return Array.from({ length: count }, (_, i) => lo + ((hi - lo) * i) / (count - 1));
    };

    const xOverPerFace = Math.max(0, safeNx - nxOuter);
    const yOverPerFace = Math.max(0, safeNy - nyOuter);

    if (xOverPerFace > 0 && yOverPerFace === 0) {
      // Overflow only on X faces (top & bottom): place inner bars along y = iy0 & y = iy1
      const innerXs = buildInnerFacePositions(xOverPerFace, ix0, ix1, outerX);
      for (const x of innerXs) {
        coords.push({ x, y: iy0, layer: 2 });
        coords.push({ x, y: iy1, layer: 2 });
      }
    } else if (yOverPerFace > 0 && xOverPerFace === 0) {
      // Overflow only on Y faces (left & right): place inner bars along x = ix0 & x = ix1
      const innerYs = buildInnerFacePositions(yOverPerFace, iy0, iy1, outerY);
      for (const y of innerYs) {
        coords.push({ x: ix0, y, layer: 2 });
        coords.push({ x: ix1, y, layer: 2 });
      }
    } else {
      // Overflow on both X and Y faces: form a symmetric concentric inner rectangular ring of exact count `overflow`
      const m = Math.max(2, Math.round(overflow / 2));
      const half = Math.max(2, Math.floor((m + 2) / 2));
      let innerNx: number;
      let innerNy: number;
      if (xOverPerFace >= yOverPerFace) {
        innerNx = Math.max(2, m + 2 - half);
        innerNy = half;
      } else {
        innerNy = Math.max(2, m + 2 - half);
        innerNx = half;
      }
      const innerXs = buildInnerFacePositions(innerNx, ix0, ix1, outerX);
      const innerYs = buildInnerFacePositions(innerNy, iy0, iy1, outerY);

      for (const x of innerXs) {
        coords.push({ x, y: iy0, layer: 2 });
        coords.push({ x, y: iy1, layer: 2 });
      }
      for (let j = 1; j < innerYs.length - 1; j++) {
        coords.push({ x: ix0, y: innerYs[j], layer: 2 });
        coords.push({ x: ix1, y: innerYs[j], layer: 2 });
      }
    }
  }

  // Exact pairwise minimum clear distance across ALL longitudinal bars (outer-outer, outer-inner, inner-inner)
  let minPairClear = Infinity;
  for (let i = 0; i < coords.length; i++) {
    for (let j = i + 1; j < coords.length; j++) {
      const clearDist = Math.hypot(coords[i].x - coords[j].x, coords[i].y - coords[j].y) - mainDb;
      if (clearDist < minPairClear) minPairClear = clearDist;
    }
  }
  const minClearSpacingCm = Number((Number.isFinite(minPairClear) ? Math.max(0, minPairClear) : 0).toFixed(2));
  const reqClearSpacingCm = Number(reqClear.toFixed(2));
  const innerBarCount = coords.length - outerBarCount;

  return {
    barCoords: coords,
    nxOuter,
    nyOuter,
    outerBarCount,
    innerBarCount,
    minClearSpacingCm,
    reqClearSpacingCm,
    isTwoLayer: innerBarCount > 0,
    passed: minClearSpacingCm >= reqClear - 0.02,
  };
}

/**
 * Computes an exact Whitney-stress-block P-M interaction diagram (phiPn, phiMn)
 * using strain compatibility for all discrete column bar layers.
 */
function computeColumnPMCurve(
  b: number,
  h: number,
  barCoords: ColumnBarCoord[],
  barArea: number,
  fc: number,
  fy: number,
  beta1: number
): ColumnPMPoint[] {
  const Es = 2.04e6; // kgf/cm^2
  const ecu = 0.003;
  const ag = b * h;
  const ast = barCoords.length * barArea;
  const p0Kgf = 0.85 * fc * (ag - ast) + fy * ast;
  const maxPhiPnKgf = 0.65 * 0.8 * p0Kgf; // tied column cap 0.80 * phi * P0 (規範 22.4.2.1)

  const dMax = Math.max(...barCoords.map((p) => p.y), h * 0.85);
  const points: ColumnPMPoint[] = [];

  // Pure compression cap
  points.push({ phiPnKn: Number((maxPhiPnKgf / KN_TO_KGF).toFixed(1)), phiMnKnm: 0 });

  // Sweep neutral axis depth c from 1.25*h down to 0.08*h
  const cRatios = [1.25, 1.05, 0.9, 0.78, 0.66, 0.56, 0.48, 0.4, 0.34, 0.28, 0.22, 0.16, 0.11, 0.07];
  for (const r of cRatios) {
    const c = r * h;
    const a = Math.min(h, beta1 * c);
    const cc = 0.85 * fc * a * b;
    let pn = cc;
    let mn = cc * (h / 2 - a / 2);

    // Extreme tension steel strain at y = dMax from top fiber (distance from top = h - y)
    const dt = dMax;
    const et = (ecu * (dt - c)) / Math.max(c, 0.01);
    const ey = fy / Es;
    let phi = 0.65;
    if (et >= 0.005) phi = 0.9;
    else if (et > ey) phi = 0.65 + 0.25 * ((et - ey) / (0.005 - ey));

    for (const bar of barCoords) {
      const distFromTop = h - bar.y;
      const strain = (ecu * (c - distFromTop)) / Math.max(c, 0.01);
      const stress = Math.max(-fy, Math.min(fy, strain * Es));
      const inCompZone = distFromTop < a;
      const forceBar = barArea * (inCompZone ? stress - 0.85 * fc : stress);
      pn += forceBar;
      mn += forceBar * (h / 2 - distFromTop);
    }

    const phiPn = Math.min(maxPhiPnKgf, phi * pn);
    const phiMn = Math.max(0, phi * Math.abs(mn));
    points.push({
      phiPnKn: Number((phiPn / KN_TO_KGF).toFixed(1)),
      phiMnKnm: Number((phiMn / KNM_TO_KGFCM).toFixed(1)),
    });
  }

  // Pure tension point
  points.push({
    phiPnKn: Number(((-0.9 * ast * fy) / KN_TO_KGF).toFixed(1)),
    phiMnKnm: 0,
  });

  return points;
}

/**
 * Evaluates P-M demand/capacity utilization ratio by intersecting the radial ray from (0,0) through (Mu, Pu)
 * against the computed phiPn-phiMn interaction curve.
 */
function evaluatePMUtilization(puKn: number, muKnm: number, curve: ColumnPMPoint[]): number {
  const demandR = Math.hypot(muKnm, puKn);
  if (demandR < 1e-3) return 0.05;

  // Find interpolation of Mn capacity at Pu level (or radial ray intersection)
  let capMnAtPu = 1;
  let maxPhiPn = curve[0]?.phiPnKn ?? 1;
  for (let i = 0; i < curve.length - 1; i++) {
    const p1 = curve[i];
    const p2 = curve[i + 1];
    if ((puKn <= p1.phiPnKn && puKn >= p2.phiPnKn) || (puKn >= p1.phiPnKn && puKn <= p2.phiPnKn)) {
      const t = (puKn - p1.phiPnKn) / (p2.phiPnKn - p1.phiPnKn || 1);
      capMnAtPu = Math.max(capMnAtPu, p1.phiMnKnm + t * (p2.phiMnKnm - p1.phiMnKnm));
    }
  }
  const axialRatio = puKn > 0 ? puKn / Math.max(maxPhiPn, 1) : 0;
  const momentRatio = Math.abs(muKnm) / Math.max(capMnAtPu, 1);
  return Number(Math.max(axialRatio, momentRatio).toFixed(3));
}

/**
 * Taiwan 112 Concrete Code §18.4.5.3(b)-(d) & §18.4.5.5 longitudinal bar diameter multiplier k_db:
 * - fy <= 4,200 kgf/cm² (SD420/SD420W): 6.0 * db
 * - fy = 5,000 kgf/cm² (SD490):         5.5 * db
 * - fy >= 5,600 kgf/cm² (SD550/SD550W): 5.0 * db
 */
export function getClause1845DbMultiplier(fyKgfCm2: number): number {
  if (fyKgfCm2 <= 4500) return 6.0;
  if (fyKgfCm2 <= 5250) return 5.5;
  return 5.0;
}

/**
 * Compute full Taiwan 112 Concrete Code §18.4.5 (18.4.5.1–18.4.5.5) & §25.7.2.3 breakdown
 * from exact main bar center-to-center spacing (s_ctc), clear spacing (s_clr), axial load ratio,
 * and end/mid stirrup configurations.
 */
function buildColumnClause1845Detail(input: {
  b: number;
  h: number;
  lengthCm: number;
  coverCm: number;
  fc: number;
  fy: number;
  fyt: number;
  puKn: number;
  mainBar: RebarSpec;
  stirrupBarEnd: RebarSpec;
  stirrupBarMid: RebarSpec;
  nx: number;
  ny: number;
  legsX: number;
  legsY: number;
  legsXMid: number;
  legsYMid: number;
  stirrupSpacingEndCm: number;
  xFaceEndEval: RowLateralSupportEval;
  yFaceEndEval: RowLateralSupportEval;
  xFaceMidEval: RowLateralSupportEval;
  yFaceMidEval: RowLateralSupportEval;
  midasLcrCm?: number;
}): ColumnClause1845Detail {
  const {
    b,
    h,
    lengthCm,
    coverCm,
    fc,
    fy,
    fyt,
    puKn,
    mainBar,
    stirrupBarEnd,
    nx,
    ny,
    legsX,
    legsY,
    legsXMid,
    legsYMid,
    stirrupSpacingEndCm,
    xFaceEndEval,
    yFaceEndEval,
    xFaceMidEval,
    yFaceMidEval,
    midasLcrCm,
  } = input;

  const ag = b * h;
  const puKgf = Math.max(0, puKn) * KN_TO_KGF;
  const axialLoadRatio = Number((puKgf / Math.max(ag * fc, 1)).toFixed(3));
  const isHighAxialOrFc = puKgf > 0.3 * ag * fc + 1e-6 || fc > 700 + 1e-6;
  const lateralSupportClause: '18.4.5.2(e)' | '18.4.5.2(f)' = isHighAxialOrFc
    ? '18.4.5.2(f)'
    : '18.4.5.2(e)';
  const hxLimitEndCm = isHighAxialOrFc ? 20.0 : 35.0;

  const riEnd = Number(calcStirrupInsideBendRadiusCm(stirrupBarEnd.db).toFixed(2));
  const xFace: ColumnFaceSpacingDetail = {
    faceDimCm: b,
    outerBarCount: nx,
    stirrupBendRadiusCm: riEnd,
    bendInsetCm: xFaceEndEval.bendInsetCm,
    ctcSpanCm: xFaceEndEval.ctcSpanCm,
    adjacentCtcCm: xFaceEndEval.adjacentCtcSpacingCm,
    adjacentClearCm: xFaceEndEval.adjacentClearSpacingCm,
    alternateCtcCm: xFaceEndEval.alternateCtcSpacingCm,
    canSkipAlternateEnd: xFaceEndEval.canSkipAlternateBar,
    endSkipBlockedReason: xFaceEndEval.skipBlockedReason,
    minLegsEnd: xFaceEndEval.minRequiredLegs,
    providedLegsEnd: legsY,
    supportedIndicesEnd: xFaceEndEval.supportedIndices,
    hasCrosstieEnd: xFaceEndEval.hasCrosstie,
    hxEndCm: xFaceEndEval.hxCm,
    maxUnsupClearEndCm: xFaceEndEval.maxUnsupportedClearDistCm,
    endPassed: xFaceEndEval.passed,
    minLegsMid: xFaceMidEval.minRequiredLegs,
    providedLegsMid: legsYMid,
    supportedIndicesMid: xFaceMidEval.supportedIndices,
    hasCrosstieMid: xFaceMidEval.hasCrosstie,
    hxMidCm: xFaceMidEval.hxCm,
    maxUnsupClearMidCm: xFaceMidEval.maxUnsupportedClearDistCm,
    midPassed: xFaceMidEval.passed,
  };
  const yFace: ColumnFaceSpacingDetail = {
    faceDimCm: h,
    outerBarCount: ny,
    stirrupBendRadiusCm: riEnd,
    bendInsetCm: yFaceEndEval.bendInsetCm,
    ctcSpanCm: yFaceEndEval.ctcSpanCm,
    adjacentCtcCm: yFaceEndEval.adjacentCtcSpacingCm,
    adjacentClearCm: yFaceEndEval.adjacentClearSpacingCm,
    alternateCtcCm: yFaceEndEval.alternateCtcSpacingCm,
    canSkipAlternateEnd: yFaceEndEval.canSkipAlternateBar,
    endSkipBlockedReason: yFaceEndEval.skipBlockedReason,
    minLegsEnd: yFaceEndEval.minRequiredLegs,
    providedLegsEnd: legsX,
    supportedIndicesEnd: yFaceEndEval.supportedIndices,
    hasCrosstieEnd: yFaceEndEval.hasCrosstie,
    hxEndCm: yFaceEndEval.hxCm,
    maxUnsupClearEndCm: yFaceEndEval.maxUnsupportedClearDistCm,
    endPassed: yFaceEndEval.passed,
    minLegsMid: yFaceMidEval.minRequiredLegs,
    providedLegsMid: legsXMid,
    supportedIndicesMid: yFaceMidEval.supportedIndices,
    hasCrosstieMid: yFaceMidEval.hasCrosstie,
    hxMidCm: yFaceMidEval.hxCm,
    maxUnsupClearMidCm: yFaceMidEval.maxUnsupportedClearDistCm,
    midPassed: yFaceMidEval.passed,
  };
  const hasHxEnd = xFaceEndEval.hasCrosstie || yFaceEndEval.hasCrosstie;
  const hasHxMid = xFaceMidEval.hasCrosstie || yFaceMidEval.hasCrosstie;

  // §18.4.5.1 confinement zone length lo
  const loMinSectionCm = Math.max(b, h);
  const loMinSpanCm = Number((lengthCm / 6).toFixed(1));
  const loMinAbsCm = 45;
  const loCm = Math.round(Math.max(loMinSectionCm, lengthCm / 6, loMinAbsCm, midasLcrCm ?? 0));

  // §18.4.5.3 & §18.4.5.5 spacing limits (bidirectional s_o only on faces with crossties)
  const dbMultiplier = getClause1845DbMultiplier(fy);
  const sMaxQuarterDimCm = Number((Math.min(b, h) / 4).toFixed(3));
  const sMaxDbCm = Number((dbMultiplier * mainBar.db).toFixed(3));
  const s0XCm = xFaceEndEval.hasCrosstie
    ? Number(Math.max(10, Math.min(15, 10 + (35 - xFaceEndEval.hxCm) / 3)).toFixed(3))
    : undefined;
  const s0YCm = yFaceEndEval.hasCrosstie
    ? Number(Math.max(10, Math.min(15, 10 + (35 - yFaceEndEval.hxCm) / 3)).toFixed(3))
    : undefined;
  const s0Candidates = [s0XCm, s0YCm].filter((v): v is number => v !== undefined);
  const s0FormulaCm =
    s0Candidates.length > 0 ? Number(Math.min(...s0Candidates).toFixed(3)) : undefined;
  const sMaxEndCm = Number(
    Math.min(sMaxQuarterDimCm, sMaxDbCm, s0FormulaCm ?? 15.0).toFixed(3)
  );
  const sMaxMidCm = Number(Math.min(15.0, sMaxDbCm).toFixed(3));

  // §18.4.5.4 (Table 18.4.5.4) back-solved confinement stirrup spacing S in BOTH X and Y directions
  const coreB = Math.max(1, b - 2 * coverCm);
  const coreH = Math.max(1, h - 2 * coverCm);
  const achRaw = coreB * coreH;
  const achCm2 = Number(achRaw.toFixed(1));
  const bcXRaw = Math.max(1, b - 2 * coverCm - stirrupBarEnd.db);
  const bcYRaw = Math.max(1, h - 2 * coverCm - stirrupBarEnd.db);
  const bcXCm = Number(bcXRaw.toFixed(2));
  const bcYCm = Number(bcYRaw.toFixed(2));
  const ashXRaw = legsX * stirrupBarEnd.area;
  const ashYRaw = legsY * stirrupBarEnd.area;
  const ashXCm2 = Number(ashXRaw.toFixed(3));
  const ashYCm2 = Number(ashYRaw.toFixed(3));

  const rawRatioA = 0.3 * (ag / Math.max(achRaw, 1) - 1) * (fc / Math.max(fyt, 1));
  const rawRatioB = 0.09 * (fc / Math.max(fyt, 1));
  const rawKf = Math.max(1.0, fc / 1750 + 0.6);
  const nl = Math.max(
    4,
    xFaceEndEval.supportedIndices.length * 2 + yFaceEndEval.supportedIndices.length * 2 - 4
  );
  const rawKn = nl / Math.max(nl - 2, 1);
  const rawRatioC =
    isHighAxialOrFc && puKgf > 0
      ? 0.2 * rawKf * rawKn * (puKgf / Math.max(fyt * achRaw, 1))
      : undefined;
  const rawRatioReq = Math.max(rawRatioA, rawRatioB, rawRatioC ?? 0);

  const ashRatioA = Number(rawRatioA.toFixed(5));
  const ashRatioB = Number(rawRatioB.toFixed(5));
  const kf = Number(rawKf.toFixed(3));
  const kn = Number(rawKn.toFixed(3));
  const ashRatioC = rawRatioC !== undefined ? Number(rawRatioC.toFixed(5)) : undefined;
  const ashRatioReq = Number(rawRatioReq.toFixed(5));

  // Back-solve spacing S from Ash / (ratio * bc) for both X (Ash,x with bc,y) and Y (Ash,y with bc,x)
  const sMax1XCm = Number((ashXRaw / Math.max(rawRatioA * bcYRaw, 1e-6)).toFixed(3));
  const sMax1YCm = Number((ashYRaw / Math.max(rawRatioA * bcXRaw, 1e-6)).toFixed(3));
  const sMax1Cm = Number(Math.min(sMax1XCm, sMax1YCm).toFixed(3));

  const sMax2XCm = Number((ashXRaw / Math.max(rawRatioB * bcYRaw, 1e-6)).toFixed(3));
  const sMax2YCm = Number((ashYRaw / Math.max(rawRatioB * bcXRaw, 1e-6)).toFixed(3));
  const sMax2Cm = Number(Math.min(sMax2XCm, sMax2YCm).toFixed(3));

  const sMax3XCm =
    rawRatioC !== undefined && rawRatioC > 1e-6
      ? Number((ashXRaw / (rawRatioC * bcYRaw)).toFixed(3))
      : undefined;
  const sMax3YCm =
    rawRatioC !== undefined && rawRatioC > 1e-6
      ? Number((ashYRaw / (rawRatioC * bcXRaw)).toFixed(3))
      : undefined;
  const sMax3Cm =
    sMax3XCm !== undefined && sMax3YCm !== undefined
      ? Number(Math.min(sMax3XCm, sMax3YCm).toFixed(3))
      : undefined;

  const sMaxAshXCm = Number(Math.min(sMax1XCm, sMax2XCm, sMax3XCm ?? Infinity).toFixed(3));
  const sMaxAshYCm = Number(Math.min(sMax1YCm, sMax2YCm, sMax3YCm ?? Infinity).toFixed(3));
  const sMaxAshCm = Number(Math.min(sMax1Cm, sMax2Cm, sMax3Cm ?? Infinity).toFixed(3));
  const sMaxGovEndCm = Number(Math.min(sMaxEndCm, sMaxAshCm).toFixed(3));

  const ashReqXPerCm = Number((rawRatioReq * bcYRaw).toFixed(3));
  const ashProvXPerCm = Number((ashXRaw / Math.max(stirrupSpacingEndCm, 1)).toFixed(3));
  const ashReqYPerCm = Number((rawRatioReq * bcXRaw).toFixed(3));
  const ashProvYPerCm = Number((ashYRaw / Math.max(stirrupSpacingEndCm, 1)).toFixed(3));
  const ashPassed = stirrupSpacingEndCm <= sMaxAshCm + 0.05;

  return {
    coverCm: Number(coverCm.toFixed(2)),
    axialLoadRatio,
    isHighAxialOrFc,
    lateralSupportClause,
    hxLimitEndCm,
    hasHxEnd,
    hasHxMid,
    xFace,
    yFace,
    loMinSectionCm,
    loMinSpanCm,
    loMinAbsCm,
    loCm,
    dbMultiplier,
    sMaxQuarterDimCm,
    sMaxDbCm,
    s0XCm,
    s0YCm,
    s0FormulaCm,
    sMaxEndCm,
    sMaxMidCm,
    achCm2,
    bcXCm,
    bcYCm,
    ashXCm2,
    ashYCm2,
    ashRatioA,
    ashRatioB,
    kf,
    nl,
    kn,
    ashRatioC,
    ashRatioReq,
    ashReqXPerCm,
    ashProvXPerCm,
    ashReqYPerCm,
    ashProvYPerCm,
    sMax1XCm,
    sMax1YCm,
    sMax1Cm,
    sMax2XCm,
    sMax2YCm,
    sMax2Cm,
    sMax3XCm,
    sMax3YCm,
    sMax3Cm,
    sMaxAshXCm,
    sMaxAshYCm,
    sMaxAshCm,
    sMaxGovEndCm,
    ashPassed,
  };
}

/**
 * Designs RC Column longitudinal rebar, P-M check, and SMRF confinement hoops/crossties
 * per Taiwan 《建築物混凝土結構設計規範》 (112年修訂版 / 規範 18.4.4～18.4.6).
 */
export function designConcreteColumn(
  frame: FrameDef,
  force: FrameForceResult,
  rawParams: ConcreteDesignParams
): ColumnRebarDesignResult {
  const params = resolveFrameConcreteParams(frame, rawParams);
  const { b: rawB, h: rawH } = inferConcreteSectionCm(frame, params);
  const colOrient = getColumnPlanScheduleOrientation(frame);
  const hasManualOverride =
    Boolean(params.overrideB && params.overrideH && params.overrideB >= 20 && params.overrideH >= 20);
  // Align column cross-section to Global Plan X (b) × Global Plan Y (h) per Midas Gen Beta Angle:
  // Beta = 0°: H (Local z = rawH) lies along Global X, B (Local y = rawB) lies along Global Y.
  // Beta = 90°: B (Local y = rawB) lies along Global X, H (Local z = rawH) lies along Global Y.
  const b = hasManualOverride ? rawB : colOrient.isHAlongGlobalX ? rawH : rawB;
  const h = hasManualOverride ? rawH : colOrient.isHAlongGlobalX ? rawB : rawH;
  const ag = b * h;
  const lengthCm = Math.round(frame.length * 100);
  const mainBar = getRebarSpec(params.preferredColBar);
  const stirrupBar = getRebarSpec(params.preferredStirrup);
  const beta1 = computeBeta1(params.fc);

  const etabsCol = frame.etabsDesign?.kind === 'column' ? frame.etabsDesign : undefined;

  // ETABS convention: negative P = compression -> convert to positive compression Pu;
  // include biaxial bending (M3 + M2) & biaxial shear (V2 / V3) plus ETABS PMM/Shear design envelopes when available.
  const puKn = Math.max(0, -force.maxP, etabsCol?.puKn ?? 0);
  const muFromForce = Math.hypot(force.maxM3, force.maxM2 ?? 0);
  const muKnm = Math.max(
    muFromForce,
    etabsCol?.mBiaxialKnm ?? 0,
    etabsCol?.mMajorKnm ?? 0,
    etabsCol?.mMinorKnm ?? 0
  );
  const vuKn = Math.max(
    Math.abs(force.maxV2),
    Math.abs(force.maxV3 ?? 0),
    etabsCol?.vMajorKn ?? 0,
    etabsCol?.vMinorKn ?? 0
  );
  const minEtabsAsCm2 = etabsCol?.asReqCm2 ?? 0;

  // Check §18.4.5.2(f) high-axial (Pu > 0.3*Ag*f'c) or high-strength (f'c > 700 kgf/cm²) trigger
  const puKgf = puKn * KN_TO_KGF;
  const isHighAxialOrFc = puKgf > 0.3 * ag * params.fc + 1e-6 || params.fc > 700 + 1e-6;
  const hxLimitEndCm = isHighAxialOrFc ? 20.0 : 35.0;

  // Search standard symmetrical perimeter layouts from 3x3 (8 bars) up to 8x8 (28 bars)
  const candidates: Array<[number, number]> = [
    [3, 3], // 8 bars
    [4, 3], // 10 bars
    [4, 4], // 12 bars
    [5, 4], // 14 bars
    [5, 5], // 16 bars
    [6, 5], // 18 bars
    [6, 6], // 20 bars
    [7, 6], // 22 bars
    [7, 7], // 24 bars
    [8, 7], // 26 bars
    [8, 8], // 28 bars
  ];

  const maxAggSizeCm = getMaxAggSizeCm(params);
  const maxNxOuterCap = calcMaxColumnBarsPerFace(b, params.cover, stirrupBar.db, mainBar.db, maxAggSizeCm);
  const maxNyOuterCap = calcMaxColumnBarsPerFace(h, params.cover, stirrupBar.db, mainBar.db, maxAggSizeCm);

  let chosenLayout = generateColumnBarCoordsWithSpacing(
    b,
    h,
    params.cover,
    stirrupBar.db,
    mainBar.db,
    4,
    4,
    maxAggSizeCm
  );
  let chosenCurve = computeColumnPMCurve(
    b,
    h,
    chosenLayout.barCoords,
    mainBar.area,
    params.fc,
    params.fy,
    beta1
  );
  let chosenUtil = 1.0;

  for (const [nx, ny] of candidates) {
    const total = 2 * nx + 2 * (ny - 2);
    const ast = total * mainBar.area;
    const rhoG = ast / ag;
    if (rhoG < 0.01) continue; // 規範 18.4.4.1: rho_g >= 1%
    const layout = generateColumnBarCoordsWithSpacing(
      b,
      h,
      params.cover,
      stirrupBar.db,
      mainBar.db,
      nx,
      ny,
      maxAggSizeCm
    );
    const curve = computeColumnPMCurve(b, h, layout.barCoords, mainBar.area, params.fc, params.fy, beta1);
    const util = evaluatePMUtilization(puKn, muKnm, curve);

    // Check whether this bar grid can satisfy §18.4.5.2 hx limit (35cm normal, 20cm for §18.4.5.2(f))
    const xCheck = evaluateRowLateralSupport({
      faceWidthCm: b,
      coverCm: params.cover,
      stirrupDbCm: stirrupBar.db,
      mainDbCm: mainBar.db,
      barCount: layout.nxOuter,
      maxHxCm: hxLimitEndCm,
      requireEveryBarSupported: isHighAxialOrFc,
    });
    const yCheck = evaluateRowLateralSupport({
      faceWidthCm: h,
      coverCm: params.cover,
      stirrupDbCm: stirrupBar.db,
      mainDbCm: mainBar.db,
      barCount: layout.nyOuter,
      maxHxCm: hxLimitEndCm,
      requireEveryBarSupported: isHighAxialOrFc,
    });
    const xHxSatisfiedOrSaturated = xCheck.passed || layout.nxOuter >= maxNxOuterCap;
    const yHxSatisfiedOrSaturated = yCheck.passed || layout.nyOuter >= maxNyOuterCap;

    chosenLayout = layout;
    chosenCurve = curve;
    chosenUtil = util;
    if ((util <= 0.92 && ast >= minEtabsAsCm2 - 0.01 && xHxSatisfiedOrSaturated && yHxSatisfiedOrSaturated) || rhoG >= 0.045) break;
  }

  const chosenNx = chosenLayout.nxOuter;
  const chosenNy = chosenLayout.nyOuter;
  const chosenCoords = chosenLayout.barCoords;
  const totalBars = chosenCoords.length;
  const astProvided = Number((totalBars * mainBar.area).toFixed(2));
  const rhoG = Number((astProvided / ag).toFixed(4));

  // Confinement Zone Length lo (規範 18.4.5.1): max(max(b,h), Ln/6, 45cm)
  const loCm = Math.round(Math.max(Math.max(b, h), lengthCm / 6, 45));

  // Detailed main-bar center-to-center & clear spacing evaluation (規範 18.4.5.2 & 25.7.2.3)
  const xFaceReq = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: params.cover,
    stirrupDbCm: stirrupBar.db,
    mainDbCm: mainBar.db,
    barCount: chosenNx,
    maxHxCm: hxLimitEndCm,
    requireEveryBarSupported: isHighAxialOrFc,
  });
  const yFaceReq = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: params.cover,
    stirrupDbCm: stirrupBar.db,
    mainDbCm: mainBar.db,
    barCount: chosenNy,
    maxHxCm: hxLimitEndCm,
    requireEveryBarSupported: isHighAxialOrFc,
  });
  // legsY ties X-face bars (vertical legs); legsX ties Y-face bars (horizontal legs)
  let legsX = Math.max(2, yFaceReq.minRequiredLegs);
  let legsY = Math.max(2, xFaceReq.minRequiredLegs);

  // Iterative §18.4.5.4 (Table 18.4.5.4) check: if required spacing drops below 7.5 cm with
  // minimum lateral-support legs, automatically add crosstie legs (up to nx / ny) before clamping spacing.
  const coreB = Math.max(1, b - 2 * params.cover);
  const coreH = Math.max(1, h - 2 * params.cover);
  const ach = coreB * coreH;
  const bcX = Math.max(1, b - 2 * params.cover - stirrupBar.db);
  const bcY = Math.max(1, h - 2 * params.cover - stirrupBar.db);
  const kf = Math.max(1.0, params.fc / 1750 + 0.6);

  const computeAshReqForLegs = (lx: number, ly: number) => {
    const xE = evaluateRowLateralSupport({
      faceWidthCm: b,
      coverCm: params.cover,
      stirrupDbCm: stirrupBar.db,
      mainDbCm: mainBar.db,
      barCount: chosenNx,
      providedLegs: ly,
      maxHxCm: hxLimitEndCm,
      requireEveryBarSupported: isHighAxialOrFc,
    });
    const yE = evaluateRowLateralSupport({
      faceWidthCm: h,
      coverCm: params.cover,
      stirrupDbCm: stirrupBar.db,
      mainDbCm: mainBar.db,
      barCount: chosenNy,
      providedLegs: lx,
      maxHxCm: hxLimitEndCm,
      requireEveryBarSupported: isHighAxialOrFc,
    });
    const nl = Math.max(4, xE.supportedIndices.length * 2 + yE.supportedIndices.length * 2 - 4);
    const kn = nl / Math.max(nl - 2, 1);
    const ratioA = 0.3 * (ag / Math.max(ach, 1) - 1) * (params.fc / params.fyt);
    const ratioB = 0.09 * (params.fc / params.fyt);
    const ratioC = isHighAxialOrFc ? 0.2 * kf * kn * (puKgf / Math.max(params.fyt * ach, 1)) : 0;
    const ratioReq = Math.max(ratioA, ratioB, ratioC);
    const reqX = ratioReq * bcY;
    const reqY = ratioReq * bcX;
    const sFromX = (lx * stirrupBar.area) / Math.max(reqX, 0.001);
    const sFromY = (ly * stirrupBar.area) / Math.max(reqY, 0.001);
    return { xE, yE, reqX, reqY, sFromX, sFromY };
  };

  let ashEval = computeAshReqForLegs(legsX, legsY);
  while (ashEval.sFromX < 7.5 && legsX < chosenNy) {
    legsX += 1;
    ashEval = computeAshReqForLegs(legsX, legsY);
  }
  while (ashEval.sFromY < 7.5 && legsY < chosenNx) {
    legsY += 1;
    ashEval = computeAshReqForLegs(legsX, legsY);
  }

  const xFaceEval = ashEval.xE;
  const yFaceEval = ashEval.yE;
  const hasHxEnd = xFaceEval.hasCrosstie || yFaceEval.hasCrosstie;
  const hxCm = hasHxEnd
    ? Number(
        Math.max(
          xFaceEval.hasCrosstie ? xFaceEval.hxCm : 0,
          yFaceEval.hasCrosstie ? yFaceEval.hxCm : 0
        ).toFixed(1)
      )
    : 0;
  const colMaxUnsupClearCm = Number(
    Math.max(xFaceEval.maxUnsupportedClearDistCm, yFaceEval.maxUnsupportedClearDistCm).toFixed(1)
  );

  // Maximum confinement spacing s_max (規範 18.4.5.3) + ETABS transverse shear rebar At Major / Minor if present
  const dbMult = getClause1845DbMultiplier(params.fy);
  const s0Formula = hasHxEnd ? Math.max(10, Math.min(15, 10 + (35 - hxCm) / 3)) : 15;
  const sMaxEnd = Math.min(Math.min(b, h) / 4, dbMult * mainBar.db, s0Formula);
  const etabsAtReqX = etabsCol?.atMajorCm2PerCm ?? 0;
  const etabsAtReqY = etabsCol?.atMinorCm2PerCm ?? 0;
  const sFromEtabsAt = Math.min(
    etabsAtReqX > 0.001 ? (legsX * stirrupBar.area) / etabsAtReqX : 25,
    etabsAtReqY > 0.001 ? (legsY * stirrupBar.area) / etabsAtReqY : 25
  );
  const sFromAsh = Math.min(ashEval.sFromX, ashEval.sFromY, sFromEtabsAt);
  const stirrupSpacingEndCm = Math.max(
    7.5,
    Math.min(Math.floor(Math.min(sMaxEnd, sFromAsh, 10) * 2) / 2, 15)
  );

  // Mid-zone max spacing (規範 18.4.5.5)
  const sMaxMid = Math.min(15, dbMult * mainBar.db);
  const stirrupSpacingMidCm = Math.min(15, Math.floor(sMaxMid));

  // Column Shear Check (規範 22.5 & 18.4.6)
  const dCol = h - params.cover - stirrupBar.db - mainBar.db / 2;
  const ashSingleSet = Math.min(legsX, legsY) * stirrupBar.area;
  const vcKgf = 0.53 * (1 + puKgf / (140 * ag)) * Math.sqrt(params.fc) * b * dCol;
  const vsKgf = (ashSingleSet * params.fyt * dCol) / stirrupSpacingEndCm;
  const phiVnKn = Number(((0.75 * (vcKgf + vsKgf)) / KN_TO_KGF).toFixed(1));

  // Mid-zone (non-confined) transverse reinforcement (規範 18.4.5.5 & 25.7.2.3):
  // Outside lo, every corner & alternate bar must satisfy §25.7.2.3 (clear <= 15cm),
  // without the §18.4.5.2 hx <= 35/20cm confinement cap, plus shear capacity check.
  const stirrupBarMid = stirrupBar;
  const xFaceMidReq = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: params.cover,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: chosenNx,
  });
  const yFaceMidReq = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: params.cover,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: chosenNy,
  });
  let legsXMid = Math.max(2, yFaceMidReq.minRequiredLegs);
  let legsYMid = Math.max(2, xFaceMidReq.minRequiredLegs);
  const ashSingleSetMidInit = Math.min(legsXMid, legsYMid) * stirrupBarMid.area;
  const vsMidInitKgf = (ashSingleSetMidInit * params.fyt * dCol) / Math.max(stirrupSpacingMidCm, 1);
  const phiVnMidInitKn = (0.75 * (vcKgf + vsMidInitKgf)) / KN_TO_KGF;
  if (phiVnMidInitKn < vuKn) {
    legsXMid = Math.max(legsXMid, legsX);
    legsYMid = Math.max(legsYMid, legsY);
  }
  const xFaceMidEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: params.cover,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: chosenNx,
    providedLegs: legsYMid,
  });
  const yFaceMidEval = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: params.cover,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: chosenNy,
    providedLegs: legsXMid,
  });
  const hxMidCm = Number(Math.max(xFaceMidEval.hxCm, yFaceMidEval.hxCm).toFixed(1));
  const midLegsDiffer =
    legsXMid !== legsX || legsYMid !== legsY || stirrupBarMid.size !== stirrupBar.size;

  const clause1845 = buildColumnClause1845Detail({
    b,
    h,
    lengthCm,
    coverCm: params.cover,
    fc: params.fc,
    fy: params.fy,
    fyt: params.fyt,
    puKn,
    mainBar,
    stirrupBarEnd: stirrupBar,
    stirrupBarMid,
    nx: chosenNx,
    ny: chosenNy,
    legsX,
    legsY,
    legsXMid,
    legsYMid,
    stirrupSpacingEndCm,
    xFaceEndEval: xFaceEval,
    yFaceEndEval: yFaceEval,
    xFaceMidEval,
    yFaceMidEval,
  });

  // Controlling axis for Ash/s scalar display
  const xUtilAsh = clause1845.ashReqXPerCm / Math.max(clause1845.ashProvXPerCm, 0.001);
  const yUtilAsh = clause1845.ashReqYPerCm / Math.max(clause1845.ashProvYPerCm, 0.001);
  const ashReqPerCm = xUtilAsh >= yUtilAsh ? clause1845.ashReqXPerCm : clause1845.ashReqYPerCm;
  const ashProvPerCm = xUtilAsh >= yUtilAsh ? clause1845.ashProvXPerCm : clause1845.ashProvYPerCm;

  const checks: CodeCheckItem[] = [
    {
      clause: '規範 18.4.4.1',
      title: '柱縱向鋼筋比 ρg (1%–6%)',
      requirement: '1.00% ≤ ρg ≤ 6.00%',
      provided: `${(rhoG * 100).toFixed(2)}% (${totalBars}-${mainBar.size})`,
      passed: rhoG >= 0.01 && rhoG <= 0.06,
    },
    {
      clause: '規範 22.4',
      title: '軸壓彎矩互制檢核 (P-M)',
      requirement: 'D/C ≤ 1.00',
      provided: `D/C = ${chosenUtil.toFixed(3)}（軸力比 Pu/Agf'c = ${clause1845.axialLoadRatio.toFixed(3)}）`,
      passed: chosenUtil <= 1.0,
    },
    {
      clause: '規範 25.2.3',
      title: '柱縱向鋼筋最小淨距 (≥max(4cm, 1.5db, 4/3dagg))',
      requirement: `≥ ${chosenLayout.reqClearSpacingCm.toFixed(2)} cm（dagg=${maxAggSizeCm}cm，含§25.3.2彎折內縮）`,
      provided: chosenLayout.isTwoLayer
        ? `${chosenLayout.minClearSpacingCm.toFixed(2)} cm（外排排不下，已自動排第二排：外 ${chosenLayout.outerBarCount}＋內 ${chosenLayout.innerBarCount} 支）`
        : `${chosenLayout.minClearSpacingCm.toFixed(2)} cm（中心距 X=${clause1845.xFace.adjacentCtcCm}/Y=${clause1845.yFace.adjacentCtcCm}，淨距 X=${clause1845.xFace.adjacentClearCm}/Y=${clause1845.yFace.adjacentClearCm} cm）`,
      passed: chosenLayout.passed,
    },
    {
      clause: `規範 ${clause1845.lateralSupportClause}`,
      title: '柱箍筋與繫筋橫向支撐（主筋中心距 hx 與無支承淨距）',
      requirement: !clause1845.hasHxEnd
        ? '僅外箍筋（無繫筋，無 hx）；無支承淨距 ≤ 15.0 cm'
        : clause1845.isHighAxialOrFc
        ? 'Pu>0.3Agf\'c 或 f\'c>700：每根主筋皆須支撐，hx ≤ 20.0 cm'
        : '角隅與隔根主筋受支撐(≤135°)，hx ≤ 35.0 cm 且無支承淨距 ≤ 15.0 cm',
      provided: clause1845.hasHxEnd
        ? `hx=${hxCm.toFixed(1)} cm，無支承淨距 ${colMaxUnsupClearCm.toFixed(1)} cm（中心距 X=${clause1845.xFace.adjacentCtcCm}/Y=${clause1845.yFace.adjacentCtcCm} cm，${legsX}×${legsY} 肢）`
        : `無 hx（僅外箍筋 ${legsX}×${legsY} 肢，無繫筋），無支承淨距 ${colMaxUnsupClearCm.toFixed(1)} cm（中心距 X=${clause1845.xFace.adjacentCtcCm}/Y=${clause1845.yFace.adjacentCtcCm} cm）`,
      passed: xFaceEval.passed && yFaceEval.passed,
    },
    {
      clause: '規範 18.4.5.1',
      title: '柱端圍束區長度 lo',
      requirement: `lo ≥ max(柱深 ${clause1845.loMinSectionCm}, Ln/6=${clause1845.loMinSpanCm}, 45) cm`,
      provided: `lo = ${loCm} cm（首箍距支承面 5.0 cm）`,
      passed: loCm >= Math.max(clause1845.loMinSectionCm, clause1845.loMinSpanCm, 45) - 0.5,
    },
    {
      clause: '規範 18.4.5.3 / 18.4.5.4',
      title: '柱端圍束區 (lo) 箍筋最大間距 S（含表 18.4.5.4 雙向反求）',
      requirement: `s ≤ min(b/4=${clause1845.sMaxQuarterDimCm.toFixed(2)}, ${clause1845.dbMultiplier}db=${clause1845.sMaxDbCm.toFixed(2)}, ${clause1845.s0FormulaCm !== undefined ? `so=${clause1845.s0FormulaCm.toFixed(3)}` : '15.00(無hx)'}, smax1=${clause1845.sMax1Cm.toFixed(3)}, smax2=${clause1845.sMax2Cm.toFixed(3)}${clause1845.sMax3Cm !== undefined ? `, smax3=${clause1845.sMax3Cm.toFixed(3)}` : ''}) = ${clause1845.sMaxGovEndCm.toFixed(3)} cm`,
      provided: `${stirrupBar.size}@${stirrupSpacingEndCm}cm (${legsX}×${legsY} 肢 · X向≤${clause1845.sMaxAshXCm.toFixed(2)} / Y向≤${clause1845.sMaxAshYCm.toFixed(2)} cm)`,
      passed: stirrupSpacingEndCm <= clause1845.sMaxGovEndCm + 0.05,
    },
    {
      clause: '規範 18.4.5.5',
      title: '柱中央非圍束區箍筋間距與支撐 (§25.7.2.3)',
      requirement: `s_mid ≤ min(15, ${clause1845.dbMultiplier}db=${clause1845.sMaxDbCm.toFixed(2)}) = ${clause1845.sMaxMidCm.toFixed(2)} cm 且無支承淨距 ≤ 15.0 cm`,
      provided: `${stirrupBarMid.size}@${stirrupSpacingMidCm}cm (${legsXMid}×${legsYMid} 肢 · ${clause1845.hasHxMid ? `hx=${hxMidCm}cm` : '僅外箍筋・無hx'})`,
      passed: stirrupSpacingMidCm <= clause1845.sMaxMidCm + 0.01 && xFaceMidEval.passed && yFaceMidEval.passed,
    },
    {
      clause: '規範 18.4.6',
      title: '柱抗剪設計強度 φVn',
      requirement: `φVn ≥ ${vuKn.toFixed(1)} kN`,
      provided: `${phiVnKn.toFixed(1)} kN`,
      passed: phiVnKn >= vuKn - 0.5,
    },
    ...(etabsCol && (etabsCol.bcMajorRatio || etabsCol.bcMinorRatio)
      ? [
          {
            clause: '規範 18.4.2 (ETABS)',
            title: '強柱弱梁檢核 (B/C Ratio)',
            requirement: 'B/C Ratio ≤ 1.00 (ΣMnc ≥ 1.2 ΣMnb)',
            provided: `強軸=${(etabsCol.bcMajorRatio ?? 0).toFixed(3)} · 弱軸=${(etabsCol.bcMinorRatio ?? 0).toFixed(3)}`,
            passed:
              (etabsCol.bcMajorRatio ?? 0) <= 1.0 && (etabsCol.bcMinorRatio ?? 0) <= 1.0,
          },
        ]
      : []),
    ...(etabsCol && (etabsCol.jsMajorRatio || etabsCol.jsMinorRatio)
      ? [
          {
            clause: '規範 18.5.4 (ETABS)',
            title: '梁柱接頭剪力檢核 (JS Ratio)',
            requirement: 'JS Ratio ≤ 1.00',
            provided: `強軸=${(etabsCol.jsMajorRatio ?? 0).toFixed(3)} · 弱軸=${(etabsCol.jsMinorRatio ?? 0).toFixed(3)}`,
            passed:
              (etabsCol.jsMajorRatio ?? 0) <= 1.0 && (etabsCol.jsMinorRatio ?? 0) <= 1.0,
          },
        ]
      : []),
  ];

  return {
    kind: 'column',
    frameId: frame.id,
    label: frame.label,
    story: frame.story,
    sectionLabel: `${b}×${h} cm`,
    b,
    h,
    betaAngleDeg: colOrient.betaAngleDeg,
    localAxisX: colOrient.localAxisX,
    localAxisY: colOrient.localAxisY,
    fc: params.fc,
    fy: params.fy,
    fyt: params.fyt,
    lengthCm,
    ag,
    puKn: Number(puKn.toFixed(1)),
    muKnm: Number(muKnm.toFixed(1)),
    vuKn: Number(vuKn.toFixed(1)),
    mainBar,
    nx: chosenNx,
    ny: chosenNy,
    innerBarCount: chosenLayout.innerBarCount,
    minBarClearSpacingCm: chosenLayout.minClearSpacingCm,
    reqBarClearSpacingCm: chosenLayout.reqClearSpacingCm,
    totalBars,
    astProvided,
    rhoG,
    barCoords: chosenCoords,
    stirrupBar,
    stirrupBarMid,
    legsX,
    legsY,
    legsXMid,
    legsYMid,
    hxCm,
    hxMidCm,
    loCm,
    stirrupSpacingEndCm,
    stirrupSpacingMidCm,
    ashReqPerCm,
    ashProvPerCm,
    clause1845,
    phiVnKn,
    pmCurve: chosenCurve,
    pmUtilization: chosenUtil,
    checks,
    allPassed: checks.every((c) => c.passed),
    rebarSummaryText: midLegsDiffer
      ? `主筋 ${totalBars}-${mainBar.size} (ρ=${(rhoG * 100).toFixed(2)}%) · 箍筋 端${stirrupBar.size}@${stirrupSpacingEndCm}(${legsX}×${legsY}肢)/中${stirrupBarMid.size}@${stirrupSpacingMidCm}(${legsXMid}×${legsYMid}肢)`
      : `主筋 ${totalBars}-${mainBar.size} (ρ=${(rhoG * 100).toFixed(2)}%) · 箍筋 ${stirrupBar.size}@${stirrupSpacingEndCm}/${stirrupSpacingMidCm}cm (${legsX}×${legsY}肢)`,
  };
}

export function designMemberRebar(
  frame: FrameDef,
  force: FrameForceResult,
  params: ConcreteDesignParams
): RebarDesignResult {
  if (frame.type === 'column') {
    return designConcreteColumn(frame, force, params);
  }
  return designConcreteBeam(frame, force, params);
}

/**
 * Converts a Midas Gen `.mgn` DesignDB beam rebar record (I/M/J sections with multi-layer
 * corner/middle top bars, bottom bars, and stirrups) into a full CAD & Taiwan 112 code-check result.
 */
function buildBeamFromMidasRebar(
  frame: FrameDef,
  midas: MidasBeamRebarDesign,
  force: FrameForceResult | null,
  rawParams: ConcreteDesignParams
): BeamRebarDesignResult {
  const params = resolveFrameConcreteParams(frame, rawParams);
  const b = Math.round(
    params.overrideB && params.overrideB >= 20 ? params.overrideB : Math.max(frame.width * 100, 20)
  );
  const h = Math.round(
    params.overrideH && params.overrideH >= 25 ? params.overrideH : Math.max(frame.depth * 100, 30)
  );
  const lengthCm = Math.round(frame.length * 100);
  const beta1 = computeBeta1(params.fc);
  const rhoMin = Math.max((0.8 * Math.sqrt(params.fc)) / params.fy, 14 / params.fy);
  const rhoTensionCtrl = 0.85 * beta1 * (params.fc / params.fy) * (0.003 / (0.003 + 0.005));
  const rhoMax = Math.min(params.seismicClass === 'SMRF' ? 0.025 : 0.03, rhoTensionCtrl);

  const stLeft = midas.iSection.mainStirrup || midas.jSection.mainStirrup || midas.mSection.mainStirrup;
  const stRight = midas.jSection.mainStirrup || stLeft;
  const stMid = midas.mSection.mainStirrup || stLeft;
  const stirrupBar = getRebarSpecByName(stLeft?.rebarName || params.preferredStirrup);
  const rawLegsLeft = Math.max(2, stLeft?.number || stRight?.number || 2);
  const rawLegsRight = Math.max(2, stRight?.number || rawLegsLeft);
  const rawLegsMid = Math.max(2, stMid?.number || 2);
  const rawLeftSpacingCm = stLeft?.spacingCm || 15;
  const rawRightSpacingCm = stRight?.spacingCm || rawLeftSpacingCm;
  const rawMidSpacingCm = stMid?.spacingCm || Math.min(rawLeftSpacingCm, rawRightSpacingCm);
  const stirrupSpacingLeftCm = snapConservativeStirrupSpacing(
    rawLeftSpacingCm,
    params.allowedStirrupSpacings
  );
  const stirrupSpacingRightCm = snapConservativeStirrupSpacing(
    rawRightSpacingCm,
    params.allowedStirrupSpacings
  );
  const stirrupSpacingEndCm = Math.min(stirrupSpacingLeftCm, stirrupSpacingRightCm);
  const stirrupSpacingMidCm = snapConservativeStirrupSpacing(
    rawMidSpacingCm,
    params.allowedStirrupSpacings
  );

  // Midas TopCovering is typically centroid-to-edge (e.g. 6.35cm), so d ≈ h - TopCovering
  const coverEff = Math.min(Math.max(midas.coverTopCm, 4.0), h * 0.22);
  const d = Number((h - coverEff).toFixed(2));

  const stations = force?.stations || [];
  const mLeft = Math.abs(stations[0]?.m3 ?? force?.maxM3 ?? 0);
  const mMid = Math.abs(stations[Math.floor(stations.length / 2)]?.m3 ?? (force?.maxM3 ?? 0) * 0.5);
  const mRight = Math.abs(stations[stations.length - 1]?.m3 ?? force?.maxM3 ?? 0);

  // Split Midas Gen beam bars into 2 physical layers per 規範 25.2.1 & 25.2.2:
  // Preserves explicit Layer-2 XML splits when Layer-1 fits, and automatically overflows Layer-1 to
  // Layer-2 whenever actual horizontal clear spacing falls below max(2.5 cm, db, (4/3) d_agg).
  const maxAggSizeCm = getMaxAggSizeCm(params);
  const splitMidasBarsIntoLayers = (
    l1Count: number,
    l2Count: number,
    barDb: number
  ): [number, number] => {
    const maxPerRow = calcMaxBarsPerRow(b, params.cover, stirrupBar.db, barDb, maxAggSizeCm);
    return splitBeamBarsIntoLayers(l1Count, maxPerRow, l2Count);
  };

  const buildZoneFromMidas = (
    zoneName: string,
    sec: MidasBeamSectionRebar,
    muNeg: number,
    muPos: number
  ): BeamZoneRebar => {
    const topAll = [...sec.topCornerBars, ...sec.topMiddleBars];
    const topL1Bars = topAll.filter((x) => x.layer <= 1);
    const topL2Bars = topAll.filter((x) => x.layer >= 2);
    const topBar = getRebarSpecByName(
      topL1Bars[0]?.rebarName || topAll[0]?.rebarName || params.preferredBeamBar
    );
    const rawTopL1 = topL1Bars.reduce((s, x) => s + x.number, 0);
    const rawTopL2 = topL2Bars.reduce((s, x) => s + x.number, 0);
    const topLayers = splitMidasBarsIntoLayers(rawTopL1, rawTopL2, topBar.db);
    const topBar2 =
      topL2Bars.length > 0
        ? getRebarSpecByName(topL2Bars[0].rebarName)
        : topLayers[1] > 0
          ? topBar
          : undefined;
    const topCount = Math.max(2, topLayers[0] + topLayers[1]);
    const topProvided = Number(
      topAll.reduce((s, x) => s + x.number * getRebarSpecByName(x.rebarName).area, 0).toFixed(2)
    );

    const botL1Bars = sec.bottomBars.filter((x) => x.layer <= 1);
    const botL2Bars = sec.bottomBars.filter((x) => x.layer >= 2);
    const botBar = getRebarSpecByName(
      botL1Bars[0]?.rebarName || sec.bottomBars[0]?.rebarName || topBar.metricName
    );
    const rawBotL1 = botL1Bars.reduce((s, x) => s + x.number, 0);
    const rawBotL2 = botL2Bars.reduce((s, x) => s + x.number, 0);
    const botLayers = splitMidasBarsIntoLayers(rawBotL1, rawBotL2, botBar.db);
    const botBar2 =
      botL2Bars.length > 0
        ? getRebarSpecByName(botL2Bars[0].rebarName)
        : botLayers[1] > 0
          ? botBar
          : undefined;
    const botCount = Math.max(2, botLayers[0] + botLayers[1]);
    const botProvided = Number(
      sec.bottomBars.reduce((s, x) => s + x.number * getRebarSpecByName(x.rebarName).area, 0).toFixed(2)
    );

    const dTop = calcBeamCentroidEffectiveDepth(d, topLayers, topBar, topBar2);
    const dBot = calcBeamCentroidEffectiveDepth(d, botLayers, botBar, botBar2);
    const reqTopMidas = (sec.reqAsTopCornerCm2 || 0) + (sec.reqAsTopMiddleCm2 || 0);
    const asTopReq =
      reqTopMidas > 0
        ? reqTopMidas
        : muNeg > 0.1
          ? calcFlexuralAsReq(muNeg, b, dTop, params.fc, params.fy)
          : Number((rhoMin * b * d).toFixed(2));
    const asBotReq =
      (sec.reqAsBottomCm2 || 0) > 0
        ? sec.reqAsBottomCm2!
        : muPos > 0.1
          ? calcFlexuralAsReq(muPos, b, dBot, params.fc, params.fy)
          : Number((rhoMin * b * d).toFixed(2));

    return {
      zoneName,
      muNegKnm: Number(muNeg.toFixed(1)),
      muPosKnm: Number(muPos.toFixed(1)),
      asTopReq: Number(asTopReq.toFixed(2)),
      asBotReq: Number(asBotReq.toFixed(2)),
      topCount,
      topBar,
      topBar2,
      topLayers,
      topProvided: topProvided > 0 ? topProvided : Number((topCount * topBar.area).toFixed(2)),
      botCount,
      botBar,
      botBar2,
      botLayers,
      botProvided: botProvided > 0 ? botProvided : Number((botCount * botBar.area).toFixed(2)),
      phiMnTopKnm: calcPhiMnKnm(topProvided || topCount * topBar.area, b, dTop, params.fc, params.fy),
      phiMnBotKnm: calcPhiMnKnm(botProvided || botCount * botBar.area, b, dBot, params.fc, params.fy),
      rhoTop: Number(((topProvided || topCount * topBar.area) / Math.max(b * d, 1)).toFixed(4)),
      rhoBot: Number(((botProvided || botCount * botBar.area) / Math.max(b * d, 1)).toFixed(4)),
    };
  };

  // Enforce 規範 18.6.4.2 lateral support within 2h beam end zones (every alternate bar supported, <= 135°, clear <= 15 cm)
  const firstStirrupOffsetCm = 5;
  const endZoneLengthCm = computeBeamStirrupEndZoneCm({ lengthCm, h }, params, 'girder');
  const fullSpanConfined = 2 * h >= lengthCm / 2;

  const rawLeft = buildZoneFromMidas('I 端 (A-A)', midas.iSection, mLeft, mLeft * 0.5);
  const rawMid = buildZoneFromMidas('跨中 (B-B)', midas.mSection, mMid * 0.35, mMid);
  const rawRight = buildZoneFromMidas('J 端 (C-C)', midas.jSection, mRight, mRight * 0.5);

  const left = balanceBeamZoneLayersForCrosstieSupport(
    rawLeft,
    b,
    params.cover,
    stirrupBar.db,
    d,
    params.fc,
    params.fy
  );
  const mid = fullSpanConfined
    ? balanceBeamZoneLayersForCrosstieSupport(
        rawMid,
        b,
        params.cover,
        stirrupBar.db,
        d,
        params.fc,
        params.fy
      )
    : rawMid;
  const right = balanceBeamZoneLayersForCrosstieSupport(
    rawRight,
    b,
    params.cover,
    stirrupBar.db,
    d,
    params.fc,
    params.fy
  );

  const vuMaxKn = Math.abs(force?.maxV2 ?? 0);
  const phiV = 0.75;
  const vcKgfFull = 0.53 * Math.sqrt(params.fc) * b * d;
  const vcEndKgf = params.seismicClass === 'SMRF' ? 0 : vcKgfFull;
  const leftLatReq = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, left);
  const rightLatReq = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, right);
  const midLatReq = fullSpanConfined
    ? evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, mid)
    : null;

  const stirrupLegsLeft = Math.max(rawLegsLeft, leftLatReq.minRequiredLegs);
  const stirrupLegsRight = Math.max(rawLegsRight, rightLatReq.minRequiredLegs);
  const stirrupLegsMid = midLatReq
    ? Math.max(rawLegsMid, midLatReq.minRequiredLegs)
    : rawLegsMid;
  const stirrupLegs = Math.max(2, stirrupLegsLeft, stirrupLegsRight);
  const upgradedByCode = stirrupLegsLeft > rawLegsLeft || stirrupLegsRight > rawLegsRight;

  const leftLatEval = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, left, stirrupLegsLeft);
  const rightLatEval = evaluateBeamZoneLateralSupport(b, params.cover, stirrupBar.db, right, stirrupLegsRight);
  const endMaxUnsupportedClearCm = Number(
    Math.max(leftLatEval.maxUnsupportedClearCm, rightLatEval.maxUnsupportedClearCm).toFixed(1)
  );

  const av = stirrupLegs * stirrupBar.area;
  const vsProvEndKgf = (av * params.fyt * d) / Math.max(stirrupSpacingEndCm, 1);
  const phiVnEndKn = Number(((phiV * (vcEndKgf + vsProvEndKgf)) / KN_TO_KGF).toFixed(1));
  const vsReqKgf = Math.max(0, (vuMaxKn * KN_TO_KGF) / phiV - vcEndKgf);

  const maxRho = Math.max(left.rhoTop, left.rhoBot, mid.rhoTop, mid.rhoBot, right.rhoTop, right.rhoBot);
  const minRho = Math.min(left.rhoTop, left.rhoBot, mid.rhoTop, mid.rhoBot, right.rhoTop, right.rhoBot);
  const maxMuNeg = Math.max(left.muNegKnm, right.muNegKnm);
  const minEndPhiMnNeg = Math.min(left.phiMnTopKnm, right.phiMnTopKnm);
  const smrfMinRatio = params.seismicClass === 'SMRF' ? 0.5 : 0.33;
  const sMaxEndCode =
    params.seismicClass === 'SMRF'
      ? Math.min(d / 4, 6 * left.topBar.db, 15)
      : Math.min(d / 4, 8 * left.topBar.db, 15);
  const spacingAudit = evaluateBeamSectionBarSpacing(
    b,
    params.cover,
    stirrupBar.db,
    { left, mid, right },
    maxAggSizeCm
  );

  const checks: CodeCheckItem[] = [
    {
      clause: '規範 9.6.1.2',
      title: '最小抗彎鋼筋比 ρmin (Midas 配筋)',
      requirement: `ρ ≥ ${(rhoMin * 100).toFixed(2)}%`,
      provided: `${(minRho * 100).toFixed(2)}%`,
      passed: minRho >= rhoMin - 0.0002,
    },
    {
      clause: '規範 18.6.3.1',
      title: '耐震梁最大鋼筋比 ρmax',
      requirement: `ρ ≤ ${(rhoMax * 100).toFixed(2)}%`,
      provided: `${(maxRho * 100).toFixed(2)}%`,
      passed: maxRho <= rhoMax + 0.0005,
    },
    {
      clause: '規範 18.6.3.2',
      title: '梁端正負彎矩強度比',
      requirement: `M+ ≥ ${Math.round(smrfMinRatio * 100)}% M-`,
      provided: `${Math.round((left.phiMnBotKnm / Math.max(left.phiMnTopKnm, 1)) * 100)}%`,
      passed: left.phiMnBotKnm >= left.phiMnTopKnm * smrfMinRatio - 1,
    },
    {
      clause: '規範 22.2',
      title: '斷面抗彎設計強度 φMn',
      requirement: maxMuNeg > 0.1 ? `φMn ≥ ${maxMuNeg.toFixed(1)} kN·m` : '依 Midas DesignDB',
      provided: `${minEndPhiMnNeg.toFixed(1)} kN·m`,
      passed: maxMuNeg <= 0.1 || minEndPhiMnNeg >= maxMuNeg - 0.5,
    },
    {
      clause: '規範 25.2.1',
      title: '同層水平主筋最小淨間距 (≥max(2.5cm, db, 4/3dagg))',
      requirement: `≥ ${spacingAudit.reqHorizClearCm.toFixed(2)} cm（dagg=${maxAggSizeCm}cm，含§25.3.2彎折內縮，單排上限 ${spacingAudit.maxPerRowSample} 支）`,
      provided: `${spacingAudit.minHorizClearCm.toFixed(2)} cm${spacingAudit.hasTwoLayers ? '（雙排配置）' : '（單排配置）'}`,
      passed: spacingAudit.horizPassed,
    },
    {
      clause: '規範 25.2.2',
      title: '多層水平主筋對齊與層間淨間距',
      requirement: '上層直接配置於下層之上，層間淨間距 ≥ 2.50 cm',
      provided: spacingAudit.hasTwoLayers
        ? `雙排垂直對齊，層間淨間距 ${spacingAudit.layerClearCm.toFixed(2)} cm`
        : '單排配置（不適用雙層）',
      passed: !spacingAudit.hasTwoLayers || (spacingAudit.allLayersAligned && spacingAudit.layerClearCm >= 2.5),
    },
    {
      clause: '規範 18.6.4.4',
      title: '第一個閉合箍筋距支承構材面',
      requirement: 's_first ≤ 5.0 cm',
      provided: `${firstStirrupOffsetCm.toFixed(1)} cm（兩端支承面起算）`,
      passed: firstStirrupOffsetCm <= 5.0 + 1e-6,
    },
    {
      clause: '規範 18.6.4.2',
      title: '梁端 2h 內主筋橫向支撐與淨距 (≤135°/≤15cm)',
      requirement: '每隔一根主筋受閉合箍筋轉角(≤135°)或繫筋支撐，無支承淨距 ≤ 15.0 cm',
      provided: `${
        endMaxUnsupportedClearCm <= 0.05
          ? `左 ${stirrupLegsLeft} 肢／右 ${stirrupLegsRight} 肢（全數主筋受支撐）`
          : `左 ${stirrupLegsLeft} 肢／右 ${stirrupLegsRight} 肢（最大無支承淨距 ${endMaxUnsupportedClearCm.toFixed(1)} cm）`
      }${upgradedByCode ? `〔原 Midas ${rawLegsLeft}/${rawLegsRight} 肢，已依規範補設繫筋〕` : ''}`,
      passed: leftLatEval.passed && rightLatEval.passed,
    },
    {
      clause: '規範 18.6.4.4',
      title: '塑鉸區 (2h) 圍束箍筋間距',
      requirement: `s0 ≤ ${sMaxEndCode.toFixed(1)} cm (2h=${endZoneLengthCm}cm)`,
      provided: `${stirrupLegs}肢-${stirrupBar.metricName}@${stirrupSpacingEndCm}cm`,
      passed: stirrupSpacingEndCm <= sMaxEndCode + 0.5,
    },
    {
      clause: '規範 18.6.5',
      title: '抗剪設計強度 φVn',
      requirement: vuMaxKn > 0.1 ? `φVn ≥ ${vuMaxKn.toFixed(1)} kN` : '依 Midas DesignDB',
      provided: `${phiVnEndKn.toFixed(1)} kN`,
      passed: vuMaxKn <= 0.1 || phiVnEndKn >= vuMaxKn - 0.5,
    },
  ];

  return {
    kind: 'beam',
    frameId: frame.id,
    label: frame.label,
    story: frame.story,
    sectionLabel: `${b}×${h} cm`,
    b,
    h,
    fc: params.fc,
    fy: params.fy,
    fyt: params.fyt,
    lengthCm,
    d,
    beta1,
    rhoMin,
    rhoMax,
    zones: { left, mid, right },
    stirrupBar,
    stirrupLegs,
    stirrupLegsLeft,
    stirrupLegsMid,
    stirrupLegsRight,
    firstStirrupOffsetCm,
    endMaxUnsupportedClearCm,
    minBarClearSpacingCm: spacingAudit.minHorizClearCm,
    reqBarClearSpacingCm: spacingAudit.reqHorizClearCm,
    layerClearSpacingCm: spacingAudit.hasTwoLayers ? spacingAudit.layerClearCm : undefined,
    endZoneLengthCm,
    stirrupSpacingEndCm,
    stirrupSpacingLeftCm,
    stirrupSpacingRightCm,
    stirrupSpacingMidCm,
    vuMaxKnm: Number(vuMaxKn.toFixed(1)),
    vcKn: Number((vcEndKgf / KN_TO_KGF).toFixed(1)),
    vsReqKn: Number((vsReqKgf / KN_TO_KGF).toFixed(1)),
    phiVnEndKn,
    checks,
    allPassed: checks.every((c) => c.passed),
    rebarSummaryText: `[Midas .mgn] ${midas.summaryText}`,
  };
}

/**
 * Converts a Midas Gen `.mgn` DesignDB column rebar record (CornerBar + MidMajorAxisBar + MidMinorAxisBar
 * + Major/Minor End & Mid Stirrups) into a full CAD, P-M curve & Taiwan 112 code-check result.
 */
function buildColumnFromMidasRebar(
  frame: FrameDef,
  midas: MidasColumnRebarDesign,
  force: FrameForceResult | null,
  rawParams: ConcreteDesignParams
): ColumnRebarDesignResult {
  const params = resolveFrameConcreteParams(frame, rawParams);
  // Midas Gen SB convention: frame.width = B (Local y = Size[1]), frame.depth = H (Local z = Size[0]).
  // Map Local (y, z) to Global Plan (X horizontal = b, Y vertical = h) using Beta Angle:
  // - Beta = 0° (isHAlongGlobalX=true):  b (Global X) = H (Local z), h (Global Y) = B (Local y)
  // - Beta = 90° (isHAlongGlobalX=false): b (Global X) = B (Local y), h (Global Y) = H (Local z)
  const colOrient = getColumnPlanScheduleOrientation(frame);
  const rawLocalB = Math.round(Math.max(frame.width * 100, 30));
  const rawLocalH = Math.round(Math.max(frame.depth * 100, 30));
  const b = Math.round(
    params.overrideB && params.overrideB >= 25
      ? params.overrideB
      : colOrient.isHAlongGlobalX
        ? rawLocalH
        : rawLocalB
  );
  const h = Math.round(
    params.overrideH && params.overrideH >= 25
      ? params.overrideH
      : colOrient.isHAlongGlobalX
        ? rawLocalB
        : rawLocalH
  );
  const ag = b * h;
  const lengthCm = Math.round(frame.length * 100);
  const beta1 = computeBeta1(params.fc);

  const mainBar = getRebarSpecByName(midas.cornerBar.rebarName || params.preferredColBar);
  const stEnd = midas.majorStirrup || midas.minorStirrup;
  const stMid = midas.majorStirrupMid || midas.minorStirrupMid || stEnd;
  const stirrupBar = getRebarSpecByName(stEnd?.rebarName || params.preferredStirrup);
  const stirrupBarMid = getRebarSpecByName(
    stMid?.rebarName || stEnd?.rebarName || params.preferredStirrup
  );

  // Midas Gen column rebar axis definition:
  // - MidMajorAxisBar: intermediate bars on the two faces parallel to Local y (length B), resisting My about Local y.
  // - MidMinorAxisBar: intermediate bars on the two faces parallel to Local z (length H), resisting Mz about Local z.
  // Map to Schedule Global-X horizontal faces (nx) and Global-Y vertical faces (ny) per Beta Angle:
  const midAlongLocalYFace = Math.max(0, Math.round(midas.midMajorAxisBar.number / 2));
  const midAlongLocalZFace = Math.max(0, Math.round(midas.midMinorAxisBar.number / 2));
  const midXPerFace = colOrient.isHAlongGlobalX ? midAlongLocalZFace : midAlongLocalYFace;
  const midYPerFace = colOrient.isHAlongGlobalX ? midAlongLocalYFace : midAlongLocalZFace;
  const rawNx = Math.max(2, 2 + midXPerFace);
  const rawNy = Math.max(2, 2 + midYPerFace);

  const coverClear = Math.max(3.5, Math.min(midas.coverCm - stirrupBar.db - mainBar.db / 2, 6.0));
  const maxAggSizeCm = getMaxAggSizeCm(params);
  const colLayout = generateColumnBarCoordsWithSpacing(
    b,
    h,
    coverClear,
    stirrupBar.db,
    mainBar.db,
    rawNx,
    rawNy,
    maxAggSizeCm
  );
  const nx = colLayout.nxOuter;
  const ny = colLayout.nyOuter;
  const barCoords = colLayout.barCoords;
  const totalBars = barCoords.length;
  const astProvided = Number((totalBars * mainBar.area).toFixed(2));
  const rhoG = Number((astProvided / Math.max(ag, 1)).toFixed(4));

  const puKn = Math.max(0, -(force?.maxP ?? 0));
  const muKnm = Math.abs(force?.maxM3 ?? 0);
  const vuKn = Math.abs(force?.maxV2 ?? 0);

  const pmCurve = computeColumnPMCurve(b, h, barCoords, mainBar.area, params.fc, params.fy, beta1);
  const pmUtilization =
    puKn > 0.1 || muKnm > 0.1 ? evaluatePMUtilization(puKn, muKnm, pmCurve) : 0;

  const puKgf = puKn * KN_TO_KGF;
  const isHighAxialOrFc = puKgf > 0.3 * ag * params.fc + 1e-6 || params.fc > 700 + 1e-6;
  const hxLimitEndCm = isHighAxialOrFc ? 20.0 : 35.0;

  const xFaceReq = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: coverClear,
    stirrupDbCm: stirrupBar.db,
    mainDbCm: mainBar.db,
    barCount: nx,
    maxHxCm: hxLimitEndCm,
    requireEveryBarSupported: isHighAxialOrFc,
  });
  const yFaceReq = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: coverClear,
    stirrupDbCm: stirrupBar.db,
    mainDbCm: mainBar.db,
    barCount: ny,
    maxHxCm: hxLimitEndCm,
    requireEveryBarSupported: isHighAxialOrFc,
  });
  // Midas Gen stirrup axis definition:
  // - MajorStirrupBar: legs running parallel to Local z (depth H, resisting major-plane shear Vz).
  // - MinorStirrupBar: legs running parallel to Local y (width B, resisting minor-plane shear Vy).
  // Map to Schedule legsX (horizontal legs along Global X, tying Y-face bars)
  // and legsY (vertical legs along Global Y, tying X-face bars) per Beta Angle:
  const rawMajorLegs = Math.max(2, midas.majorStirrup?.number || 2);
  const rawMinorLegs = Math.max(2, midas.minorStirrup?.number || 2);
  const rawLegsX = colOrient.isHAlongGlobalX ? rawMajorLegs : rawMinorLegs;
  const rawLegsY = colOrient.isHAlongGlobalX ? rawMinorLegs : rawMajorLegs;
  // legsX ties Y-face bars (horizontal legs); legsY ties X-face bars (vertical legs)
  const legsX = Math.max(rawLegsX, yFaceReq.minRequiredLegs);
  const legsY = Math.max(rawLegsY, xFaceReq.minRequiredLegs);
  const colLegsUpgraded = legsX > rawLegsX || legsY > rawLegsY;
  const xFaceEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: coverClear,
    stirrupDbCm: stirrupBar.db,
    mainDbCm: mainBar.db,
    barCount: nx,
    providedLegs: legsY,
    maxHxCm: hxLimitEndCm,
    requireEveryBarSupported: isHighAxialOrFc,
  });
  const yFaceEval = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: coverClear,
    stirrupDbCm: stirrupBar.db,
    mainDbCm: mainBar.db,
    barCount: ny,
    providedLegs: legsX,
    maxHxCm: hxLimitEndCm,
    requireEveryBarSupported: isHighAxialOrFc,
  });
  const hasHxEnd = xFaceEval.hasCrosstie || yFaceEval.hasCrosstie;
  const hxCm = hasHxEnd
    ? Number(
        Math.max(
          xFaceEval.hasCrosstie ? xFaceEval.hxCm : 0,
          yFaceEval.hasCrosstie ? yFaceEval.hxCm : 0
        ).toFixed(1)
      )
    : 0;
  const colMaxUnsupClearCm = Number(
    Math.max(xFaceEval.maxUnsupportedClearDistCm, yFaceEval.maxUnsupportedClearDistCm).toFixed(1)
  );

  // Mid-zone (non-confined) transverse reinforcement from Midas MajorStirrupBarM / MinorStirrupBarM
  // validated against Taiwan 112 concrete code §18.4.5.5 & §25.7.2.3 (alternate bar & clear <= 15 cm).
  const rawMajorLegsMid = Math.max(2, midas.majorStirrupMid?.number ?? midas.majorStirrup?.number ?? 2);
  const rawMinorLegsMid = Math.max(2, midas.minorStirrupMid?.number ?? midas.minorStirrup?.number ?? 2);
  const rawLegsXMid = colOrient.isHAlongGlobalX ? rawMajorLegsMid : rawMinorLegsMid;
  const rawLegsYMid = colOrient.isHAlongGlobalX ? rawMinorLegsMid : rawMajorLegsMid;
  const xFaceMidReq = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: coverClear,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: nx,
  });
  const yFaceMidReq = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: coverClear,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: ny,
  });
  const legsXMid = Math.max(rawLegsXMid, yFaceMidReq.minRequiredLegs);
  const legsYMid = Math.max(rawLegsYMid, xFaceMidReq.minRequiredLegs);
  const midLegsUpgraded = legsXMid > rawLegsXMid || legsYMid > rawLegsYMid;
  const xFaceMidEval = evaluateRowLateralSupport({
    faceWidthCm: b,
    coverCm: coverClear,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: nx,
    providedLegs: legsYMid,
  });
  const yFaceMidEval = evaluateRowLateralSupport({
    faceWidthCm: h,
    coverCm: coverClear,
    stirrupDbCm: stirrupBarMid.db,
    mainDbCm: mainBar.db,
    barCount: ny,
    providedLegs: legsXMid,
  });
  const hxMidCm = Number(Math.max(xFaceMidEval.hxCm, yFaceMidEval.hxCm).toFixed(1));
  const midasLcrCm = Math.max(midas.lcrEndICm || 0, midas.lcrEndJCm || 0);

  const stirrupSpacingEndCm = snapConservativeStirrupSpacing(
    stEnd?.spacingCm || 10,
    params.allowedStirrupSpacings
  );
  const stirrupSpacingMidCm = snapConservativeStirrupSpacing(
    stMid?.spacingCm || 15,
    params.allowedStirrupSpacings
  );

  const clause1845 = buildColumnClause1845Detail({
    b,
    h,
    lengthCm,
    coverCm: coverClear,
    fc: params.fc,
    fy: params.fy,
    fyt: params.fyt,
    puKn,
    mainBar,
    stirrupBarEnd: stirrupBar,
    stirrupBarMid,
    nx,
    ny,
    legsX,
    legsY,
    legsXMid,
    legsYMid,
    stirrupSpacingEndCm,
    xFaceEndEval: xFaceEval,
    yFaceEndEval: yFaceEval,
    xFaceMidEval,
    yFaceMidEval,
    midasLcrCm,
  });
  const loCm = clause1845.loCm;

  const xUtilAsh = clause1845.ashReqXPerCm / Math.max(clause1845.ashProvXPerCm, 0.001);
  const yUtilAsh = clause1845.ashReqYPerCm / Math.max(clause1845.ashProvYPerCm, 0.001);
  const ashReqPerCm = xUtilAsh >= yUtilAsh ? clause1845.ashReqXPerCm : clause1845.ashReqYPerCm;
  const ashProvPerCm = xUtilAsh >= yUtilAsh ? clause1845.ashProvXPerCm : clause1845.ashProvYPerCm;

  const ashSingleSet = Math.min(legsX, legsY) * stirrupBar.area;
  const dCol = h - coverClear - stirrupBar.db - mainBar.db / 2;
  const vcKgf = 0.53 * (1 + puKgf / (140 * ag)) * Math.sqrt(params.fc) * b * dCol;
  const vsKgf = (ashSingleSet * params.fyt * dCol) / Math.max(stirrupSpacingEndCm, 1);
  const phiVnKn = Number(((0.75 * (vcKgf + vsKgf)) / KN_TO_KGF).toFixed(1));

  const checks: CodeCheckItem[] = [
    {
      clause: '規範 18.4.4.1',
      title: '柱縱向鋼筋比 ρg (Midas 配筋)',
      requirement: '1.00% ≤ ρg ≤ 6.00%',
      provided: `${(rhoG * 100).toFixed(2)}% (${totalBars}-${mainBar.metricName})`,
      passed: rhoG >= 0.01 && rhoG <= 0.06,
    },
    {
      clause: '規範 22.4',
      title: '軸壓彎矩互制檢核 (P-M)',
      requirement: puKn > 0.1 || muKnm > 0.1 ? 'D/C ≤ 1.00' : '依 Midas DesignDB',
      provided:
        puKn > 0.1 || muKnm > 0.1
          ? `D/C = ${pmUtilization.toFixed(3)}（軸力比 Pu/Agf'c = ${clause1845.axialLoadRatio.toFixed(3)}）`
          : `φPn,max = ${pmCurve[0]?.phiPnKn ?? 0} kN`,
      passed: pmUtilization <= 1.0,
    },
    {
      clause: '規範 25.2.3',
      title: '柱縱向鋼筋最小淨距 (≥max(4cm, 1.5db, 4/3dagg))',
      requirement: `≥ ${colLayout.reqClearSpacingCm.toFixed(2)} cm（dagg=${maxAggSizeCm}cm，含§25.3.2彎折內縮）`,
      provided: colLayout.isTwoLayer
        ? `${colLayout.minClearSpacingCm.toFixed(2)} cm（外排排不下，已自動排第二排：外 ${colLayout.outerBarCount}＋內 ${colLayout.innerBarCount} 支）`
        : `${colLayout.minClearSpacingCm.toFixed(2)} cm（中心距 X=${clause1845.xFace.adjacentCtcCm}/Y=${clause1845.yFace.adjacentCtcCm}，淨距 X=${clause1845.xFace.adjacentClearCm}/Y=${clause1845.yFace.adjacentClearCm} cm）`,
      passed: colLayout.passed,
    },
    {
      clause: `規範 ${clause1845.lateralSupportClause}`,
      title: '柱箍筋與繫筋橫向支撐（主筋中心距 hx 與無支承淨距）',
      requirement: !clause1845.hasHxEnd
        ? '僅外箍筋（無繫筋，無 hx）；無支承淨距 ≤ 15.0 cm'
        : clause1845.isHighAxialOrFc
        ? 'Pu>0.3Agf\'c 或 f\'c>700：每根主筋皆須支撐，hx ≤ 20.0 cm'
        : '角隅與隔根主筋受支撐(≤135°)，hx ≤ 35.0 cm 且無支承淨距 ≤ 15.0 cm',
      provided: clause1845.hasHxEnd
        ? `hx=${hxCm.toFixed(1)} cm，無支承淨距 ${colMaxUnsupClearCm.toFixed(1)} cm（中心距 X=${clause1845.xFace.adjacentCtcCm}/Y=${clause1845.yFace.adjacentCtcCm} cm，${legsX}×${legsY} 肢）${colLegsUpgraded ? `〔原 Midas ${rawLegsX}×${rawLegsY} 肢，已依規範 §${clause1845.lateralSupportClause} 補設繫筋〕` : ''}`
        : `無 hx（僅外箍筋 ${legsX}×${legsY} 肢，無繫筋），無支承淨距 ${colMaxUnsupClearCm.toFixed(1)} cm（中心距 X=${clause1845.xFace.adjacentCtcCm}/Y=${clause1845.yFace.adjacentCtcCm} cm）`,
      passed: xFaceEval.passed && yFaceEval.passed,
    },
    {
      clause: '規範 18.4.5.1',
      title: '柱端圍束區長度 lo',
      requirement: `lo ≥ max(柱深 ${clause1845.loMinSectionCm}, Ln/6=${clause1845.loMinSpanCm}, 45) cm`,
      provided: `lo = ${loCm} cm（首箍距支承面 5.0 cm）`,
      passed: loCm >= Math.max(clause1845.loMinSectionCm, clause1845.loMinSpanCm, 45) - 0.5,
    },
    {
      clause: '規範 18.4.5.3 / 18.4.5.4',
      title: '柱端圍束區 (lo) 箍筋最大間距 S（含表 18.4.5.4 雙向反求）',
      requirement: `s ≤ min(b/4=${clause1845.sMaxQuarterDimCm.toFixed(2)}, ${clause1845.dbMultiplier}db=${clause1845.sMaxDbCm.toFixed(2)}, ${clause1845.s0FormulaCm !== undefined ? `so=${clause1845.s0FormulaCm.toFixed(3)}` : '15.00(無hx)'}, smax1=${clause1845.sMax1Cm.toFixed(3)}, smax2=${clause1845.sMax2Cm.toFixed(3)}${clause1845.sMax3Cm !== undefined ? `, smax3=${clause1845.sMax3Cm.toFixed(3)}` : ''}) = ${clause1845.sMaxGovEndCm.toFixed(3)} cm`,
      provided: `${stirrupBar.metricName}@${stirrupSpacingEndCm}cm (${legsX}×${legsY} 肢 · X向≤${clause1845.sMaxAshXCm.toFixed(2)} / Y向≤${clause1845.sMaxAshYCm.toFixed(2)} cm)`,
      passed: stirrupSpacingEndCm <= clause1845.sMaxGovEndCm + 0.05,
    },
    {
      clause: '規範 18.4.5.5',
      title: '柱中央非圍束區箍筋間距與支撐 (§25.7.2.3)',
      requirement: `s_mid ≤ min(15, ${clause1845.dbMultiplier}db=${clause1845.sMaxDbCm.toFixed(2)}) = ${clause1845.sMaxMidCm.toFixed(2)} cm 且無支承淨距 ≤ 15.0 cm`,
      provided: `${stirrupBarMid.metricName}@${stirrupSpacingMidCm}cm (${legsXMid}×${legsYMid} 肢 · ${clause1845.hasHxMid ? `hx=${hxMidCm}cm` : '僅外箍筋・無hx'})${midLegsUpgraded ? `〔原 Midas ${rawLegsXMid}×${rawLegsYMid} 肢，已依規範補設繫筋〕` : ''}`,
      passed: stirrupSpacingMidCm <= clause1845.sMaxMidCm + 0.5 && xFaceMidEval.passed && yFaceMidEval.passed,
    },
    {
      clause: '規範 18.4.6',
      title: '柱抗剪設計強度 φVn',
      requirement: vuKn > 0.1 ? `φVn ≥ ${vuKn.toFixed(1)} kN` : '依 Midas DesignDB',
      provided: `${phiVnKn.toFixed(1)} kN`,
      passed: vuKn <= 0.1 || phiVnKn >= vuKn - 0.5,
    },
  ];

  return {
    kind: 'column',
    frameId: frame.id,
    label: frame.label,
    story: frame.story,
    sectionLabel: `${b}×${h} cm`,
    b,
    h,
    betaAngleDeg: colOrient.betaAngleDeg,
    localAxisX: colOrient.localAxisX,
    localAxisY: colOrient.localAxisY,
    fc: params.fc,
    fy: params.fy,
    fyt: params.fyt,
    lengthCm,
    ag,
    puKn: Number(puKn.toFixed(1)),
    muKnm: Number(muKnm.toFixed(1)),
    vuKn: Number(vuKn.toFixed(1)),
    mainBar,
    nx,
    ny,
    innerBarCount: colLayout.innerBarCount,
    minBarClearSpacingCm: colLayout.minClearSpacingCm,
    reqBarClearSpacingCm: colLayout.reqClearSpacingCm,
    totalBars,
    astProvided,
    rhoG,
    barCoords,
    stirrupBar,
    stirrupBarMid,
    legsX,
    legsY,
    legsXMid,
    legsYMid,
    hxCm,
    hxMidCm,
    loCm,
    stirrupSpacingEndCm,
    stirrupSpacingMidCm,
    ashReqPerCm,
    ashProvPerCm,
    clause1845,
    phiVnKn,
    pmCurve,
    pmUtilization,
    checks,
    allPassed: checks.every((c) => c.passed),
    rebarSummaryText: `[Midas .mgn] ${midas.summaryText}`,
  };
}

export function buildRebarDesignFromMidas(
  frame: FrameDef,
  midasRebar: MidasMemberRebarDesign,
  force: FrameForceResult | null,
  params: ConcreteDesignParams
): RebarDesignResult {
  if (midasRebar.kind === 'column') {
    return buildColumnFromMidasRebar(frame, midasRebar, force, params);
  }
  return buildBeamFromMidasRebar(frame, midasRebar, force, params);
}

/**
 * Compute a single governing envelope LoadCaseResults across all imported non-modal force tables
 * (merging station-by-station positive/negative moment & biaxial force envelopes across every combination)
 * so rebar post-processing never requires manual load combination switching.
 */
export function getGoverningEnvelopeResults(model: StructuralModel): CaseResults | undefined {
  const modalIds = new Set(
    model.loadCases.filter((lc) => lc.category === 'modal').map((lc) => lc.id)
  );
  const allEntries = Object.entries(model.resultsByCase);
  if (allEntries.length === 0) return undefined;
  const nonModalCases = allEntries
    .filter(([cid]) => !modalIds.has(cid))
    .map(([, res]) => res);
  const activeCases = nonModalCases.length > 0 ? nonModalCases : allEntries.map(([, res]) => res);
  if (activeCases.length === 1) return activeCases[0];

  const base = activeCases[0];
  const mergedForces: Record<string, FrameForceResult> = {};
  const stationEnvelopes = new Map<string, Map<number, ForceStation>>();

  for (const res of activeCases) {
    for (const [fid, f] of Object.entries(res.frameForces)) {
      let staMap = stationEnvelopes.get(fid);
      if (!staMap) {
        staMap = new Map();
        stationEnvelopes.set(fid, staMap);
      }
      for (const st of f.stations || []) {
        const key = Math.round(st.dist * 20) / 20;
        const prevSt = staMap.get(key);
        if (!prevSt) {
          staMap.set(key, {
            ...st,
            m3Pos: st.m3Pos ?? st.m3,
            m3Neg: st.m3Neg ?? st.m3,
          });
        } else {
          prevSt.m3Pos = Math.max(prevSt.m3Pos ?? prevSt.m3, st.m3Pos ?? st.m3);
          prevSt.m3Neg = Math.min(prevSt.m3Neg ?? prevSt.m3, st.m3Neg ?? st.m3);
          if (Math.abs(st.m3) > Math.abs(prevSt.m3)) prevSt.m3 = st.m3;
          if (Math.abs(st.v2) > Math.abs(prevSt.v2)) prevSt.v2 = st.v2;
          if (Math.abs(st.p) > Math.abs(prevSt.p)) prevSt.p = st.p;
          if (Math.abs(st.v3 ?? 0) > Math.abs(prevSt.v3 ?? 0)) prevSt.v3 = st.v3 ?? 0;
          if (Math.abs(st.m2 ?? 0) > Math.abs(prevSt.m2 ?? 0)) prevSt.m2 = st.m2 ?? 0;
          if (Math.abs(st.t ?? 0) > Math.abs(prevSt.t ?? 0)) prevSt.t = st.t ?? 0;
        }
      }

      const prev = mergedForces[fid];
      if (!prev) {
        mergedForces[fid] = { ...f };
      } else {
        const maxV3 =
          Math.abs(f.maxV3 ?? 0) > Math.abs(prev.maxV3 ?? 0) ? f.maxV3 : prev.maxV3;
        const maxM2 =
          Math.abs(f.maxM2 ?? 0) > Math.abs(prev.maxM2 ?? 0) ? f.maxM2 : prev.maxM2;
        const maxT =
          Math.abs(f.maxT ?? 0) > Math.abs(prev.maxT ?? 0) ? f.maxT : prev.maxT;
        mergedForces[fid] = {
          ...prev,
          maxP: Math.abs(f.maxP) > Math.abs(prev.maxP) ? f.maxP : prev.maxP,
          maxV2: Math.abs(f.maxV2) > Math.abs(prev.maxV2) ? f.maxV2 : prev.maxV2,
          maxM3: Math.abs(f.maxM3) > Math.abs(prev.maxM3) ? f.maxM3 : prev.maxM3,
          ...(maxV3 !== undefined ? { maxV3 } : {}),
          ...(maxM2 !== undefined ? { maxM2 } : {}),
          ...(maxT !== undefined ? { maxT } : {}),
          dcRatio: Math.max(prev.dcRatio, f.dcRatio),
        };
      }
    }
  }

  for (const [fid, merged] of Object.entries(mergedForces)) {
    const staMap = stationEnvelopes.get(fid);
    if (staMap && staMap.size >= 2) {
      merged.stations = Array.from(staMap.values()).sort((a, b) => a.dist - b.dist);
    }
  }

  return {
    ...base,
    caseId: 'ENVELOPE',
    frameForces: mergedForces,
  };
}

/**
 * Find all adjacent, collinear beams connected end-to-end with `seedFrame`,
 * ordered smoothly from left-to-right (increasing X, or increasing Y for vertical plan lines).
 * Walks the entire continuous beam line without arbitrary span-count truncation.
 */
export function findContinuousBeamChain(
  model: StructuralModel,
  seedFrame: FrameDef
): FrameDef[] {
  if (seedFrame.type !== 'beam') return [seedFrame];

  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const nI = nodeMap.get(seedFrame.nodeI);
  const nJ = nodeMap.get(seedFrame.nodeJ);
  if (!nI || !nJ) return [seedFrame];

  const dx0 = nJ.x - nI.x;
  const dy0 = nJ.y - nI.y;
  const len0 = Math.hypot(dx0, dy0);
  if (len0 < 1e-4) return [seedFrame];

  // Canonical positive direction: increasing X, or increasing Y if vertical in plan
  let ux = dx0 / len0;
  let uy = dy0 / len0;
  let startNode = nI;
  let endNode = nJ;
  if (ux < -0.02 || (Math.abs(ux) <= 0.02 && uy < 0)) {
    ux = -ux;
    uy = -uy;
    startNode = nJ;
    endNode = nI;
  }

  const seedZ = (nI.z + nJ.z) / 2;
  const candidateBeams = model.frames.filter((f) => {
    if (f.type !== 'beam' || f.id === seedFrame.id) return false;
    if (f.story === seedFrame.story) return true;
    const fI = nodeMap.get(f.nodeI);
    const fJ = nodeMap.get(f.nodeJ);
    if (!fI || !fJ) return false;
    return Math.abs((fI.z + fJ.z) / 2 - seedZ) < 0.2;
  });

  const nodesMatch = (
    a: { id: string; x: number; y: number; z: number },
    b: { id: string; x: number; y: number; z: number }
  ) => {
    if (a.id === b.id) return true;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.15;
  };

  const visited = new Set<string>([seedFrame.id]);
  const chain: FrameDef[] = [seedFrame];
  const maxSafeChain = Math.max(200, candidateBeams.length + 1);

  // Helper to find next collinear adjacent beam from a frontier node in a given direction sign (+1 forward, -1 backward)
  const findNext = (
    frontier: { id: string; x: number; y: number; z: number },
    dirSign: 1 | -1
  ): { frame: FrameDef; farNode: { id: string; x: number; y: number; z: number } } | null => {
    let best: {
      frame: FrameDef;
      farNode: { id: string; x: number; y: number; z: number };
      dot: number;
    } | null = null;
    for (const cand of candidateBeams) {
      if (visited.has(cand.id)) continue;
      const cI = nodeMap.get(cand.nodeI);
      const cJ = nodeMap.get(cand.nodeJ);
      if (!cI || !cJ) continue;

      let far: typeof cI | null = null;
      if (nodesMatch(frontier, cI)) far = cJ;
      else if (nodesMatch(frontier, cJ)) far = cI;
      if (!far) continue;

      const vx = far.x - frontier.x;
      const vy = far.y - frontier.y;
      const vLen = Math.hypot(vx, vy);
      if (vLen < 1e-4) continue;
      const dot = (vx / vLen) * (ux * dirSign) + (vy / vLen) * (uy * dirSign);
      // Require true collinearity (~5.7° tolerance) so distinct angled axes (e.g. 10.2° Y5/Y6) do not merge into orthogonal axes (Y1/Y2)
      if (dot >= 0.995 && (!best || dot > best.dot)) {
        best = { frame: cand, farNode: far, dot };
      }
    }
    return best ? { frame: best.frame, farNode: best.farNode } : null;
  };

  // Walk backward (left) across all continuous spans
  let leftFrontier: { id: string; x: number; y: number; z: number } = startNode;
  while (chain.length < maxSafeChain) {
    const prev = findNext(leftFrontier, -1);
    if (!prev) break;
    visited.add(prev.frame.id);
    chain.unshift(prev.frame);
    leftFrontier = prev.farNode;
  }

  // Walk forward (right) across all continuous spans
  let rightFrontier: { id: string; x: number; y: number; z: number } = endNode;
  while (chain.length < maxSafeChain) {
    const next = findNext(rightFrontier, 1);
    if (!next) break;
    visited.add(next.frame.id);
    chain.push(next.frame);
    rightFrontier = next.farNode;
  }

  return chain;
}

export interface BeamJointColumnInfo {
  hasColumn: boolean;
  columnLabel: string | null;
  /** Actual support width (cm) projected along the beam axis; 0 for non-column interior joints */
  columnWidthCm: number;
  columnSectionLabel?: string | null;
  /** True when an interior joint has no column and connects to a framing secondary beam */
  isSecondaryBeamJoint?: boolean;
  /** In-plane slope of the lower column (dx along beam axis per unit downward vertical drop; 0 = vertical) */
  lowerColSlopeDxPerDz?: number;
  /** In-plane slope of the upper column (dx along beam axis per unit upward vertical rise; 0 = vertical) */
  upperColSlopeDxPerDz?: number;
}

/**
 * Reconstruct the ordered joint nodes along a beam chain (left-to-right canonical order)
 * and return whether each frame's nodeI->nodeJ runs reversed relative to left-to-right order.
 */
function reconstructOrderedChainNodes(
  model: StructuralModel,
  chain: FrameDef[]
): {
  jointNodes: Array<{ id: string; x: number; y: number; z: number } | null>;
  reversedFlags: boolean[];
  ux: number;
  uy: number;
} {
  const n = chain.length;
  const nodeMap = new Map(model.nodes.map((nd) => [nd.id, nd]));
  const nodesNear = (
    a: { id: string; x: number; y: number; z: number },
    b: { id: string; x: number; y: number; z: number },
    tol = 0.22
  ) => a.id === b.id || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < tol;

  const jointNodes: Array<{ id: string; x: number; y: number; z: number } | null> = new Array(
    n + 1
  ).fill(null);
  const reversedFlags: boolean[] = new Array(n).fill(false);

  if (n === 1) {
    const nI = nodeMap.get(chain[0].nodeI) ?? null;
    const nJ = nodeMap.get(chain[0].nodeJ) ?? null;
    if (nI && nJ) {
      const dx = nJ.x - nI.x;
      const dy = nJ.y - nI.y;
      const len = Math.hypot(dx, dy);
      const u0x = len > 1e-4 ? dx / len : 1;
      const u0y = len > 1e-4 ? dy / len : 0;
      if (u0x < -0.02 || (Math.abs(u0x) <= 0.02 && u0y < 0)) {
        jointNodes[0] = nJ;
        jointNodes[1] = nI;
        reversedFlags[0] = true;
      } else {
        jointNodes[0] = nI;
        jointNodes[1] = nJ;
        reversedFlags[0] = false;
      }
    } else {
      jointNodes[0] = nI;
      jointNodes[1] = nJ;
    }
  } else if (n >= 2) {
    const f0I = nodeMap.get(chain[0].nodeI);
    const f0J = nodeMap.get(chain[0].nodeJ);
    const f1I = nodeMap.get(chain[1].nodeI);
    const f1J = nodeMap.get(chain[1].nodeJ);
    if (f0I && f0J && f1I && f1J) {
      if (nodesNear(f0J, f1I) || nodesNear(f0J, f1J)) {
        jointNodes[0] = f0I;
        jointNodes[1] = f0J;
        reversedFlags[0] = false;
      } else {
        jointNodes[0] = f0J;
        jointNodes[1] = f0I;
        reversedFlags[0] = true;
      }
      for (let i = 1; i < n; i++) {
        const prevJoint = jointNodes[i];
        const fiI = nodeMap.get(chain[i].nodeI);
        const fiJ = nodeMap.get(chain[i].nodeJ);
        if (!prevJoint || !fiI || !fiJ) continue;
        if (nodesNear(prevJoint, fiI)) {
          jointNodes[i + 1] = fiJ;
          reversedFlags[i] = false;
        } else {
          jointNodes[i + 1] = fiI;
          reversedFlags[i] = true;
        }
      }
    }
  }

  const firstPt = jointNodes[0];
  const lastPt = jointNodes[n];
  let ux = 1;
  let uy = 0;
  if (firstPt && lastPt) {
    const dx = lastPt.x - firstPt.x;
    const dy = lastPt.y - firstPt.y;
    const dLen = Math.hypot(dx, dy);
    if (dLen > 1e-4) {
      ux = dx / dLen;
      uy = dy / dLen;
    }
  }

  return { jointNodes, reversedFlags, ux, uy };
}

/**
 * Resolve column support presence, connected column label, and ACTUAL column width along beam axis
 * for every joint along a beam chain (works for both single-span and multi-span continuous beams,
 * ordered consistently left-to-right matching findContinuousBeamChain).
 */
export function getContinuousBeamJointColumns(
  model: StructuralModel,
  chain: FrameDef[]
): BeamJointColumnInfo[] {
  const n = chain.length;
  if (n === 0) return [];

  const chainBeamB = getActualMemberSectionCm(chain[0]).b;
  const chainBeamH = Math.max(...chain.map((f) => getActualMemberSectionCm(f).h), 40);
  const fallbackColWidthCm = Math.max(50, Math.round((chainBeamB * 1.25) / 5) * 5);

  const columns = model.frames.filter((f) => f.type === 'column');
  const nodeMap = new Map(model.nodes.map((nd) => [nd.id, nd]));
  const { jointNodes, ux, uy } = reconstructOrderedChainNodes(model, chain);

  const nodesNear = (
    a: { id: string; x: number; y: number; z: number },
    b: { id: string; x: number; y: number; z: number },
    tol = 0.25
  ) => a.id === b.id || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < tol;

  const colEntries: Array<{
    frame: FrameDef;
    nI: { id: string; x: number; y: number; z: number };
    nJ: { id: string; x: number; y: number; z: number };
  }> = [];
  for (const col of columns) {
    const cI = nodeMap.get(col.nodeI);
    const cJ = nodeMap.get(col.nodeJ);
    if (cI && cJ) colEntries.push({ frame: col, nI: cI, nJ: cJ });
  }

  // Also collect non-chain framing beams at the same elevation to identify perpendicular secondary beams / girders
  const chainIdSet = new Set(chain.map((f) => f.id));
  const otherBeams: Array<{
    frame: FrameDef;
    nI: { id: string; x: number; y: number; z: number };
    nJ: { id: string; x: number; y: number; z: number };
  }> = [];
  for (const fr of model.frames) {
    if (fr.type !== 'beam' || chainIdSet.has(fr.id)) continue;
    const bI = nodeMap.get(fr.nodeI);
    const bJ = nodeMap.get(fr.nodeJ);
    if (bI && bJ) otherBeams.push({ frame: fr, nI: bI, nJ: bJ });
  }

  const findPerpBeamAt = (pt: { id: string; x: number; y: number; z: number }) => {
    const connectedBeams = otherBeams.filter((be) => {
      if (!nodesNear(pt, be.nI, 0.25) && !nodesNear(pt, be.nJ, 0.25)) return false;
      const vx = be.nJ.x - be.nI.x;
      const vy = be.nJ.y - be.nI.y;
      const vLen = Math.hypot(vx, vy);
      if (vLen < 1e-4) return false;
      const dot = Math.abs((vx / vLen) * ux + (vy / vLen) * uy);
      return dot < 0.65;
    });
    if (connectedBeams.length === 0) return null;
    // Prefer the deepest/widest framing beam
    connectedBeams.sort((a, b) => {
      const sa = getActualMemberSectionCm(a.frame);
      const sb = getActualMemberSectionCm(b.frame);
      return sb.h * sb.b - sa.h * sa.b;
    });
    return connectedBeams[0].frame;
  };

  if (colEntries.length === 0) {
    return jointNodes.map((pt, idx) => {
      const isExterior = idx === 0 || idx === n;
      const perp = pt ? findPerpBeamAt(pt) : null;
      if (isExterior) {
        const w = perp ? getActualMemberSectionCm(perp).b : fallbackColWidthCm;
        return {
          hasColumn: true,
          columnLabel: perp?.label || null,
          columnWidthCm: w,
          isSecondaryBeamJoint: false,
        };
      }
      return {
        hasColumn: false,
        columnLabel: null,
        columnWidthCm: 0,
        isSecondaryBeamJoint: Boolean(perp),
      };
    });
  }

  const seedStory = chain[0].story;

  // First pass: check actual column connections at every joint (including lower & upper slanted column slopes)
  const calcColInPlaneSlope = (
    pt: { id: string; x: number; y: number; z: number },
    ce: { nI: { id: string; x: number; y: number; z: number }; nJ: { id: string; x: number; y: number; z: number } } | undefined,
    dir: 'down' | 'up'
  ): number => {
    if (!ce) return 0;
    const far = nodesNear(pt, ce.nI, 0.25) ? ce.nJ : ce.nI;
    const dz = dir === 'down' ? pt.z - far.z : far.z - pt.z;
    if (dz <= 0.1) return 0;
    const dAlong = (far.x - pt.x) * ux + (far.y - pt.y) * uy;
    const raw = dAlong / dz;
    return Math.abs(raw) < 0.015 ? 0 : Number(raw.toFixed(4));
  };

  const rawResults: Array<{
    pt: { id: string; x: number; y: number; z: number } | null;
    colFrame: FrameDef | null;
    lowerSlope: number;
    upperSlope: number;
    perpBeam: FrameDef | null;
  }> = jointNodes.map((pt) => {
    if (!pt) return { pt: null, colFrame: null, lowerSlope: 0, upperSlope: 0, perpBeam: null };
    const connected = colEntries.filter(
      (ce) => nodesNear(pt, ce.nI, 0.25) || nodesNear(pt, ce.nJ, 0.25)
    );
    const perpBeam = findPerpBeamAt(pt);
    if (connected.length === 0) {
      return { pt, colFrame: null, lowerSlope: 0, upperSlope: 0, perpBeam };
    }
    const lowerCol =
      connected.find(
        (ce) => ce.frame.story === seedStory && Math.min(ce.nI.z, ce.nJ.z) < pt.z - 0.1
      ) || connected.find((ce) => Math.min(ce.nI.z, ce.nJ.z) < pt.z - 0.1);
    const upperCol = connected.find((ce) => Math.max(ce.nI.z, ce.nJ.z) > pt.z + 0.1);
    const chosen =
      lowerCol ||
      connected.find((ce) => ce.frame.story === seedStory) ||
      connected[0];
    return {
      pt,
      colFrame: chosen.frame,
      lowerSlope: calcColInPlaneSlope(pt, lowerCol, 'down'),
      upperSlope: calcColInPlaneSlope(pt, upperCol, 'up'),
      perpBeam,
    };
  });

  const chainHasAnyColumn = rawResults.some((r) => r.colFrame !== null);

  return rawResults.map((r, idx) => {
    const isExterior = idx === 0 || idx === n;
    if (!r.pt) {
      return {
        hasColumn: isExterior,
        columnLabel: null,
        columnWidthCm: isExterior ? fallbackColWidthCm : 0,
        isSecondaryBeamJoint: false,
        lowerColSlopeDxPerDz: 0,
        upperColSlopeDxPerDz: 0,
      };
    }

    if (r.colFrame) {
      const colSec = getActualMemberSectionCm(r.colFrame);
      const colW = getColumnWidthAlongAxisCm(r.colFrame, ux, uy);
      const rawLabel = (r.colFrame.label || r.colFrame.id || '').trim();
      return {
        hasColumn: true,
        columnLabel: rawLabel || null,
        columnWidthCm: colW,
        columnSectionLabel: `${colSec.b}×${colSec.h}`,
        isSecondaryBeamJoint: false,
        lowerColSlopeDxPerDz: r.lowerSlope,
        upperColSlopeDxPerDz: r.upperSlope,
      };
    }

    // No column at this joint
    if (isExterior) {
      // Exterior end framing into a perpendicular girder (or isolated support)
      if (r.perpBeam) {
        const pSec = getActualMemberSectionCm(r.perpBeam);
        return {
          hasColumn: true,
          columnLabel: (r.perpBeam.label || r.perpBeam.id || '').trim() || null,
          columnWidthCm: pSec.b,
          columnSectionLabel: `${pSec.b}×${pSec.h}`,
          isSecondaryBeamJoint: false,
        };
      }
      return {
        hasColumn: true,
        columnLabel: null,
        columnWidthCm: fallbackColWidthCm,
        isSecondaryBeamJoint: false,
      };
    }

    // Interior joint without a column:
    // If this beam line is a main girder (connects to columns), any interior beam intersection is a secondary beam (小梁) -> NOT a support!
    if (chainHasAnyColumn) {
      return {
        hasColumn: false,
        columnLabel: null,
        columnWidthCm: 0,
        isSecondaryBeamJoint: Boolean(r.perpBeam),
      };
    }

    // If this entire beam line has ZERO columns (it is a secondary beam line), a deeper/equal perpendicular girder acts as its support
    if (r.perpBeam) {
      const pSec = getActualMemberSectionCm(r.perpBeam);
      if (pSec.h >= chainBeamH) {
        return {
          hasColumn: true,
          columnLabel: (r.perpBeam.label || r.perpBeam.id || '').trim() || null,
          columnWidthCm: pSec.b,
          columnSectionLabel: `${pSec.b}×${pSec.h}`,
          isSecondaryBeamJoint: false,
        };
      }
    }

    return {
      hasColumn: false,
      columnLabel: null,
      columnWidthCm: 0,
      isSecondaryBeamJoint: Boolean(r.perpBeam),
    };
  });
}

/**
 * Determine whether each joint along an ordered continuous beam chain (length = chain.length + 1)
 * is supported by an actual column in the structural model.
 */
export function getContinuousBeamJointSupports(
  model: StructuralModel,
  chain: FrameDef[]
): boolean[] {
  return getContinuousBeamJointColumns(model, chain).map((j) => j.hasColumn);
}

/**
 * Helper to select the governing Midas beam section rebar (largest top & bottom reinforcement)
 * across multiple interior sections when merging sub-elements between columns.
 */
function mergeMidasMidSections(sections: MidasBeamSectionRebar[]): MidasBeamSectionRebar {
  if (sections.length === 1) return sections[0];
  const calcTopArea = (sec: MidasBeamSectionRebar) =>
    [...sec.topCornerBars, ...sec.topMiddleBars].reduce(
      (sum, b) => sum + b.number * getRebarSpecByName(b.rebarName).area,
      0
    );
  const calcBotArea = (sec: MidasBeamSectionRebar) =>
    sec.bottomBars.reduce((sum, b) => sum + b.number * getRebarSpecByName(b.rebarName).area, 0);

  let bestTop = sections[0];
  let bestBot = sections[0];
  let bestStirrup = sections[0].mainStirrup;
  for (const sec of sections) {
    if (calcTopArea(sec) > calcTopArea(bestTop)) bestTop = sec;
    if (calcBotArea(sec) > calcBotArea(bestBot)) bestBot = sec;
    if (
      sec.mainStirrup &&
      (!bestStirrup || sec.mainStirrup.spacingCm < bestStirrup.spacingCm)
    ) {
      bestStirrup = sec.mainStirrup;
    }
  }
  return {
    topCornerBars: bestTop.topCornerBars,
    topMiddleBars: bestTop.topMiddleBars,
    bottomBars: bestBot.bottomBars,
    sideBar: bestTop.sideBar || bestBot.sideBar,
    mainStirrup: bestStirrup,
    reqAsTopCornerCm2: Math.max(...sections.map((s) => s.reqAsTopCornerCm2 || 0)) || undefined,
    reqAsTopMiddleCm2: Math.max(...sections.map((s) => s.reqAsTopMiddleCm2 || 0)) || undefined,
    reqAsBottomCm2: Math.max(...sections.map((s) => s.reqAsBottomCm2 || 0)) || undefined,
  };
}

/**
 * Build a merged column-to-column beam label from its constituent sub-element labels.
 */
function buildMergedBayLabel(frames: FrameDef[]): string {
  const uniqueLabels: string[] = [];
  for (const fr of frames) {
    const lbl = stripStoryPrefixFromLabel(fr.story, fr.label || fr.id) || (fr.label || fr.id).trim();
    if (!uniqueLabels.includes(lbl)) uniqueLabels.push(lbl);
  }
  if (uniqueLabels.length === 1) return uniqueLabels[0];
  if (uniqueLabels.length === 2) return `${uniqueLabels[0]}+${uniqueLabels[1]}`;
  return `${uniqueLabels[0]}~${uniqueLabels[uniqueLabels.length - 1]}`;
}

export interface ColumnToColumnBeamChainResult {
  /** Merged column-to-column structural beam bays (each bay has lengthCm = clear span Ln between columns) */
  bays: BeamRebarDesignResult[];
  /** The bay containing the currently selected beam frame */
  activeBay: BeamRebarDesignResult | null;
  /** Support presence at each bay boundary (length = bays.length + 1) */
  jointSupports: boolean[];
  /** Connected column/support labels at each bay boundary (length = bays.length + 1) */
  jointLabels: Array<string | null>;
  /** Crossing structural grid axis IDs at each column joint (e.g. 'X1', 'X2', 'Y1', 'Y1/Y5') */
  jointAxisLabels: Array<string | null>;
  /** 3D coordinates (m) at each bay boundary joint (length = bays.length + 1) */
  jointCoords: Array<{ x: number; y: number; z: number } | null>;
  /** Actual support column widths along the beam axis in cm (length = bays.length + 1) */
  jointWidthsCm: number[];
  /** In-plane lower column slope (dx/dz downward) at each bay boundary (length = bays.length + 1; 0 = vertical) */
  jointLowerSlopes: number[];
  /** In-plane upper column slope (dx/dz upward) at each bay boundary (length = bays.length + 1; 0 = vertical) */
  jointUpperSlopes: number[];
  /** True when another beam continues past the chain's leftmost column (e.g., skewed/stepped continuation) */
  leftContinues: boolean;
  /** True when another beam continues past the chain's rightmost column (e.g., skewed/stepped continuation) */
  rightContinues: boolean;
}

/**
 * Partitions an ordered collinear beam chain into true column-to-column structural bays:
 * - Whenever consecutive sub-elements meet at an interior secondary beam (小梁) without a column,
 *   they are merged into ONE column-to-column bay.
 * - Clear span Ln = sum(sub-element lengths) - leftColWidth/2 - rightColWidth/2.
 * - Longitudinal main rebar (left column end / mid-span across secondary beams / right column end)
 *   and stirrup confinement zones (2h at column faces only, mid-span stirrups resisting interior shear)
 *   are designed strictly according to this column-to-column clear span principle.
 */
export function buildColumnToColumnBeamChain(
  model: StructuralModel,
  chain: FrameDef[],
  activeFrameId: string,
  activeResults: CaseResults | null | undefined,
  rebarSourceMode: 'code' | 'recalc' | 'midas',
  params: ConcreteDesignParams,
  midasSortMode: MidasRebarSortMode = 'property'
): ColumnToColumnBeamChainResult {
  if (chain.length === 0) {
    return {
      bays: [],
      activeBay: null,
      jointSupports: [],
      jointLabels: [],
      jointAxisLabels: [],
      jointCoords: [],
      jointWidthsCm: [],
      jointLowerSlopes: [],
      jointUpperSlopes: [],
      leftContinues: false,
      rightContinues: false,
    };
  }

  const rawJointCols = getContinuousBeamJointColumns(model, chain);
  const { jointNodes, reversedFlags, ux, uy } = reconstructOrderedChainNodes(model, chain);

  // Detect whether another beam continues past the chain's outermost left/right column
  // (e.g., an angled/skewed or slightly eccentric continuation not merged into this straight axis)
  const nodeMap = new Map(model.nodes.map((nd) => [nd.id, nd]));
  const chainIdSet = new Set(chain.map((f) => f.id));
  const checkEndContinuation = (
    endPt: { id: string; x: number; y: number; z: number } | null,
    colWidthCm: number,
    dirSign: 1 | -1
  ): boolean => {
    if (!endPt) return false;
    const tol = Math.max(0.35, (colWidthCm / 100) * 0.65);
    for (const f of model.frames) {
      if (f.type !== 'beam' || chainIdSet.has(f.id)) continue;
      const nI = nodeMap.get(f.nodeI);
      const nJ = nodeMap.get(f.nodeJ);
      if (!nI || !nJ) continue;
      if (Math.abs((nI.z + nJ.z) / 2 - endPt.z) > 0.35) continue;
      const dI = Math.hypot(nI.x - endPt.x, nI.y - endPt.y, nI.z - endPt.z);
      const dJ = Math.hypot(nJ.x - endPt.x, nJ.y - endPt.y, nJ.z - endPt.z);
      let nearPt: typeof nI | null = null;
      let farPt: typeof nI | null = null;
      if (dI <= tol && dI <= dJ) {
        nearPt = nI;
        farPt = nJ;
      } else if (dJ <= tol) {
        nearPt = nJ;
        farPt = nI;
      }
      if (!nearPt || !farPt) continue;
      const vx = farPt.x - nearPt.x;
      const vy = farPt.y - nearPt.y;
      const vLen = Math.hypot(vx, vy);
      if (vLen < 0.25) continue;
      const dot = (vx / vLen) * (ux * dirSign) + (vy / vLen) * (uy * dirSign);
      if (dot >= 0.55) return true;
    }
    return false;
  };
  const chainLeftContinues = checkEndContinuation(
    jointNodes[0],
    rawJointCols[0]?.columnWidthCm || 60,
    -1
  );
  const chainRightContinues = checkEndContinuation(
    jointNodes[chain.length],
    rawJointCols[chain.length]?.columnWidthCm || 60,
    1
  );

  // Partition chain into column-to-column bays (merging across interior non-column / secondary-beam joints)
  const rawBays: Array<{
    frames: FrameDef[];
    reversed: boolean[];
    leftJoint: BeamJointColumnInfo;
    rightJoint: BeamJointColumnInfo;
    leftNode: { x: number; y: number; z: number } | null;
    rightNode: { x: number; y: number; z: number } | null;
  }> = [];

  let i = 0;
  while (i < chain.length) {
    const startIdx = i;
    let endIdx = i + 1;
    while (endIdx < chain.length && !rawJointCols[endIdx].hasColumn) {
      endIdx++;
    }
    const nL = jointNodes[startIdx];
    const nR = jointNodes[endIdx];
    rawBays.push({
      frames: chain.slice(startIdx, endIdx),
      reversed: reversedFlags.slice(startIdx, endIdx),
      leftJoint: rawJointCols[startIdx],
      rightJoint: rawJointCols[endIdx],
      leftNode: nL ? { x: nL.x, y: nL.y, z: nL.z } : null,
      rightNode: nR ? { x: nR.x, y: nR.y, z: nR.z } : null,
    });
    i = endIdx;
  }

  const bays: BeamRebarDesignResult[] = [];
  const jointSupports: boolean[] = [];
  const jointLabels: Array<string | null> = [];
  const jointCoords: Array<{ x: number; y: number; z: number } | null> = [];
  const jointWidthsCm: number[] = [];
  const jointLowerSlopes: number[] = [];
  const jointUpperSlopes: number[] = [];

  for (let bi = 0; bi < rawBays.length; bi++) {
    const bay = rawBays[bi];
    const leftColW = bay.leftJoint.columnWidthCm;
    const rightColW = bay.rightJoint.columnWidthCm;
    const subLengthsCm = bay.frames.map((f) => Math.max(20, Math.round(f.length * 100)));
    const centerToCenterCm = subLengthsCm.reduce((s, l) => s + l, 0);
    const clearSpanCm = Math.max(50, Math.round(centerToCenterCm - leftColW / 2 - rightColW / 2));

    // Compute interior secondary-beam intersection positions measured from the left column face (cm)
    const secondaryBeamOffsetsCm: number[] = [];
    if (bay.frames.length >= 2) {
      let acc = 0;
      for (let r = 0; r < bay.frames.length - 1; r++) {
        acc += subLengthsCm[r];
        const offsetFromFace = Math.round(acc - leftColW / 2);
        if (offsetFromFace > 5 && offsetFromFace < clearSpanCm - 5) {
          secondaryBeamOffsetsCm.push(offsetFromFace);
        }
      }
    }

    const primaryFrame =
      bay.frames.find((f) => f.id === activeFrameId) || bay.frames[0];
    const mergedLabel = buildMergedBayLabel(bay.frames);
    const mergedFrameIds = bay.frames.length >= 2 ? bay.frames.map((f) => f.id) : undefined;
    const mergedLabels = bay.frames.length >= 2 ? bay.frames.map((f) => f.label) : undefined;

    // Collect aligned forces & Midas rebar for all sub-elements in this column-to-column bay
    const subForces = bay.frames.map((f) => activeResults?.frameForces[f.id] || null);
    const subMidas = bay.frames.map((f) => {
      const m = getMidasRebarForFrame(model, f.id, midasSortMode);
      return m && m.kind === 'beam' ? m : null;
    });

    const hasMidasForBay =
      rebarSourceMode === 'midas' && subMidas.some((m) => m !== null);

    let bayDesign: BeamRebarDesignResult | null = null;

    if (hasMidasForBay) {
      // Merge Midas DesignDB beam rebar across the column-to-column bay:
      // Left end -> left column face of first sub-element; Right end -> right column face of last sub-element;
      // Mid-span -> envelope across all interior sections (including across secondary-beam nodes).
      const validMidasPairs = bay.frames
        .map((f, idx) => ({
          frame: f,
          midas: subMidas[idx],
          rev: bay.reversed[idx],
          force: subForces[idx],
        }))
        .filter((x): x is typeof x & { midas: MidasBeamRebarDesign } => x.midas !== null);

      if (validMidasPairs.length > 0) {
        const first = validMidasPairs[0];
        const last = validMidasPairs[validMidasPairs.length - 1];
        const leftSec = first.rev ? first.midas.jSection : first.midas.iSection;
        const rightSec = last.rev ? last.midas.iSection : last.midas.jSection;

        // CRITICAL: When consecutive FE sub-elements (e.g., G1-19 & G1-20 split by a secondary beam)
        // belong to the SAME Midas BeamMember (identical memberId), each sub-element references the
        // full-member MidasBeamRebarDesign (End I / Center M / End J). Never push End(I)/End(J) into
        // interiorSecs across an internal split of the same member, or End rebar pollutes Center!
        const allSameMember = validMidasPairs.every(
          (p) => p.midas.memberId === first.midas.memberId
        );

        let mergedMidSec: MidasBeamSectionRebar;
        if (allSameMember) {
          mergedMidSec = first.midas.mSection;
        } else {
          const interiorSecs: MidasBeamSectionRebar[] = [];
          for (let idx = 0; idx < validMidasPairs.length; idx++) {
            const item = validMidasPairs[idx];
            interiorSecs.push(item.midas.mSection);
            if (idx > 0 && validMidasPairs[idx - 1].midas.memberId !== item.midas.memberId) {
              interiorSecs.push(item.rev ? item.midas.jSection : item.midas.iSection);
            }
            if (
              idx < validMidasPairs.length - 1 &&
              validMidasPairs[idx + 1].midas.memberId !== item.midas.memberId
            ) {
              interiorSecs.push(item.rev ? item.midas.iSection : item.midas.jSection);
            }
          }
          mergedMidSec = mergeMidasMidSections(interiorSecs);
        }

        const mergedMidas: MidasBeamRebarDesign = {
          ...first.midas,
          coverTopCm: Math.min(...validMidasPairs.map((p) => p.midas.coverTopCm)),
          coverBottomCm: Math.min(...validMidasPairs.map((p) => p.midas.coverBottomCm)),
          iSection: leftSec,
          mSection: mergedMidSec,
          jSection: rightSec,
        };

        // Combined governing shear force across bay
        const maxBayV2 = Math.max(
          ...validMidasPairs.map((p) => Math.abs(p.force?.maxV2 ?? 0)),
          0
        );
        const maxBayM3 = Math.max(
          ...validMidasPairs.map((p) => Math.abs(p.force?.maxM3 ?? 0)),
          0
        );
        const combinedForce: FrameForceResult | null = first.force
          ? {
              ...first.force,
              maxV2: maxBayV2,
              maxM3: maxBayM3,
            }
          : null;

        const virtualFrame: FrameDef = {
          ...primaryFrame,
          label: mergedLabel,
          length: clearSpanCm / 100,
        };
        const rawMidasDesign = buildBeamFromMidasRebar(
          virtualFrame,
          mergedMidas,
          combinedForce,
          params
        );
        const endZoneLengthCm = computeBeamStirrupEndZoneCm(
          { lengthCm: clearSpanCm, h: rawMidasDesign.h },
          params,
          'girder'
        );
        bayDesign = {
          ...rawMidasDesign,
          frameId: primaryFrame.id,
          label: mergedLabel,
          lengthCm: clearSpanCm,
          clearSpanCm,
          centerToCenterCm,
          leftColWidthCm: leftColW,
          rightColWidthCm: rightColW,
          leftContinues: bi > 0 || chainLeftContinues,
          rightContinues: bi < rawBays.length - 1 || chainRightContinues,
          endZoneLengthCm,
          mergedFrameIds,
          mergedLabels,
          secondaryBeamOffsetsCm: secondaryBeamOffsetsCm.length > 0 ? secondaryBeamOffsetsCm : undefined,
        };
      }
    }

    if (!bayDesign) {
      // Code design mode (TWN-USD112): assemble unified left-to-right stations from left column to right column
      const availableForces = subForces.filter((f): f is FrameForceResult => f !== null);
      if (availableForces.length > 0) {
        const { h: bayH } = inferConcreteSectionCm(primaryFrame, params);
        const orientedStations: Array<{
          xCm: number;
          m3: number;
          m3Pos?: number;
          m3Neg?: number;
          v2: number;
        }> = [];
        let accCm = 0;
        let maxAbsM3 = 0;
        let maxAbsV2 = 0;

        for (let r = 0; r < bay.frames.length; r++) {
          const segLen = subLengthsCm[r];
          const fRes = subForces[r];
          const rev = bay.reversed[r];
          if (fRes) {
            maxAbsM3 = Math.max(maxAbsM3, Math.abs(fRes.maxM3));
            maxAbsV2 = Math.max(maxAbsV2, Math.abs(fRes.maxV2));
            const stList = fRes.stations || [];
            if (stList.length > 0) {
              for (const st of stList) {
                const localRatio = rev ? 1 - st.ratio : st.ratio;
                orientedStations.push({
                  xCm: accCm + localRatio * segLen,
                  m3: st.m3,
                  m3Pos: st.m3Pos,
                  m3Neg: st.m3Neg,
                  v2: st.v2,
                });
              }
            } else {
              orientedStations.push({ xCm: accCm, m3: fRes.maxM3, v2: fRes.maxV2 });
              orientedStations.push({
                xCm: accCm + segLen * 0.5,
                m3: Math.abs(fRes.maxM3) * 0.55,
                v2: fRes.maxV2 * 0.5,
              });
              orientedStations.push({ xCm: accCm + segLen, m3: -fRes.maxM3, v2: -fRes.maxV2 });
            }
          }
          accCm += segLen;
        }

        // Merge ETABS concrete beam design summaries across constituent bay frames (respecting segment orientation)
        const bayEtabsBeams: Array<{ rec: EtabsBeamDesignRecord; rev: boolean; idx: number }> = [];
        for (let r = 0; r < bay.frames.length; r++) {
          const ed = bay.frames[r].etabsDesign;
          if (ed && ed.kind === 'beam') {
            bayEtabsBeams.push({ rec: ed, rev: bay.reversed[r], idx: r });
          }
        }
        let mergedEtabsBeam: EtabsBeamDesignRecord | undefined;
        if (bayEtabsBeams.length > 0) {
          const firstSeg = bayEtabsBeams[0];
          const lastSeg = bayEtabsBeams[bayEtabsBeams.length - 1];
          const asTopI = firstSeg.rev ? firstSeg.rec.asTopJCm2 : firstSeg.rec.asTopICm2;
          const asBotI = firstSeg.rev ? firstSeg.rec.asBotJCm2 : firstSeg.rec.asBotICm2;
          const asTopJ = lastSeg.rev ? lastSeg.rec.asTopICm2 : lastSeg.rec.asTopJCm2;
          const asBotJ = lastSeg.rev ? lastSeg.rec.asBotICm2 : lastSeg.rec.asBotJCm2;
          const asTopM = Math.max(...bayEtabsBeams.map((x) => x.rec.asTopMCm2));
          const asBotM = Math.max(...bayEtabsBeams.map((x) => x.rec.asBotMCm2));
          const muNegI = firstSeg.rev ? firstSeg.rec.muNegJKnm : firstSeg.rec.muNegIKnm;
          const muPosI = firstSeg.rev ? firstSeg.rec.muPosJKnm : firstSeg.rec.muPosIKnm;
          const muNegJ = lastSeg.rev ? lastSeg.rec.muNegIKnm : lastSeg.rec.muNegJKnm;
          const muPosJ = lastSeg.rev ? lastSeg.rec.muPosIKnm : lastSeg.rec.muPosJKnm;
          const muNegM = Math.max(0, ...bayEtabsBeams.map((x) => x.rec.muNegMKnm ?? 0));
          const muPosM = Math.max(0, ...bayEtabsBeams.map((x) => x.rec.muPosMKnm ?? 0));
          const vRebarI = firstSeg.rev ? firstSeg.rec.vRebarJCm2PerCm : firstSeg.rec.vRebarICm2PerCm;
          const vRebarJ = lastSeg.rev ? lastSeg.rec.vRebarICm2PerCm : lastSeg.rec.vRebarJCm2PerCm;
          const vRebarM = Math.max(0, ...bayEtabsBeams.map((x) => x.rec.vRebarMCm2PerCm ?? 0));
          const vuI = firstSeg.rev ? firstSeg.rec.vuJKn : firstSeg.rec.vuIKn;
          const vuJ = lastSeg.rev ? lastSeg.rec.vuIKn : lastSeg.rec.vuJKn;
          const vuM = Math.max(0, ...bayEtabsBeams.map((x) => x.rec.vuMKn ?? 0));
          mergedEtabsBeam = {
            kind: 'beam',
            designCode: firstSeg.rec.designCode,
            asTopICm2: asTopI,
            asBotICm2: asBotI,
            asTopMCm2: asTopM,
            asBotMCm2: asBotM,
            asTopJCm2: asTopJ,
            asBotJCm2: asBotJ,
            ...(muNegI ? { muNegIKnm: muNegI } : {}),
            ...(muPosI ? { muPosIKnm: muPosI } : {}),
            ...(muNegM ? { muNegMKnm: muNegM } : {}),
            ...(muPosM ? { muPosMKnm: muPosM } : {}),
            ...(muNegJ ? { muNegJKnm: muNegJ } : {}),
            ...(muPosJ ? { muPosJKnm: muPosJ } : {}),
            ...(vRebarI ? { vRebarICm2PerCm: vRebarI } : {}),
            ...(vRebarM ? { vRebarMCm2PerCm: vRebarM } : {}),
            ...(vRebarJ ? { vRebarJCm2PerCm: vRebarJ } : {}),
            ...(vuI ? { vuIKn: vuI } : {}),
            ...(vuM ? { vuMKn: vuM } : {}),
            ...(vuJ ? { vuJKn: vuJ } : {}),
            summaryText: firstSeg.rec.summaryText,
          };
        }

        orientedStations.sort((a, b) => a.xCm - b.xCm);

        // Classify stations strictly into Column Left End / Mid-Span (across secondary beams) / Column Right End
        const endBoundaryLeft = leftColW / 2 + Math.min(2 * bayH, clearSpanCm * 0.22);
        const endBoundaryRight =
          centerToCenterCm - rightColW / 2 - Math.min(2 * bayH, clearSpanCm * 0.22);

        const leftStations = orientedStations.filter((st) => st.xCm <= endBoundaryLeft + 1);
        const rightStations = orientedStations.filter((st) => st.xCm >= endBoundaryRight - 1);
        const midStations = orientedStations.filter(
          (st) => st.xCm > endBoundaryLeft + 1 && st.xCm < endBoundaryRight - 1
        );

        const stationNegMag = (st: { m3: number; m3Neg?: number }) =>
          Math.max(Math.abs(st.m3Neg ?? st.m3), Math.abs(st.m3));
        const stationPosMag = (st: { m3: number; m3Pos?: number }) =>
          Math.max(st.m3Pos ?? 0, Math.abs(st.m3));

        const mLeftPeak =
          leftStations.length > 0
            ? Math.max(...leftStations.map(stationNegMag))
            : Math.abs(orientedStations[0]?.m3 ?? maxAbsM3);
        const mRightPeak =
          rightStations.length > 0
            ? Math.max(...rightStations.map(stationNegMag))
            : Math.abs(orientedStations[orientedStations.length - 1]?.m3 ?? maxAbsM3);

        // Mid-span sagging peak across ALL interior stations (including right at secondary-beam loads!)
        const mMidPosPeak =
          midStations.length > 0
            ? Math.max(...midStations.map(stationPosMag))
            : maxAbsM3 * 0.55;

        const leftNeg = Math.max(mLeftPeak, maxAbsM3 * 0.85);
        const rightNeg = Math.max(mRightPeak, maxAbsM3 * 0.85);
        const leftPos = Math.max(leftNeg * 0.5, mMidPosPeak * 0.45);
        const rightPos = Math.max(rightNeg * 0.5, mMidPosPeak * 0.45);
        const midPos = Math.max(mMidPosPeak, maxAbsM3 * 0.55);
        const midNeg = Math.max(leftNeg, rightNeg) * 0.25;

        // Mid-span governing shear captures concentrated shear jumps at interior secondary-beam intersections
        const midShearBoundaryL = leftColW / 2 + Math.min(2 * bayH, clearSpanCm * 0.35);
        const midShearBoundaryR =
          centerToCenterCm - rightColW / 2 - Math.min(2 * bayH, clearSpanCm * 0.35);
        const midShearStations = orientedStations.filter(
          (st) => st.xCm > midShearBoundaryL && st.xCm < midShearBoundaryR
        );
        const vuMidKn =
          midShearStations.length > 0
            ? Math.max(...midShearStations.map((st) => Math.abs(st.v2)))
            : maxAbsV2 * 0.55;

        const baseForce = availableForces[0];
        bayDesign = designConcreteBeam(primaryFrame, baseForce, params, {
          clearSpanCm,
          centerToCenterCm,
          leftColWidthCm: leftColW,
          rightColWidthCm: rightColW,
          labelOverride: mergedLabel,
          mergedFrameIds,
          mergedLabels,
          secondaryBeamOffsetsCm:
            secondaryBeamOffsetsCm.length > 0 ? secondaryBeamOffsetsCm : undefined,
          momentsOverride: {
            leftNeg,
            leftPos,
            midNeg,
            midPos,
            rightNeg,
            rightPos,
          },
          vuEndOverrideKn: maxAbsV2,
          vuMidOverrideKn: vuMidKn,
          etabsBeamOverride: mergedEtabsBeam,
        });
      }
    }

    if (bayDesign) {
      const leftLowerSlope = bay.leftJoint.lowerColSlopeDxPerDz ?? 0;
      const leftUpperSlope = bay.leftJoint.upperColSlopeDxPerDz ?? 0;
      const rightLowerSlope = bay.rightJoint.lowerColSlopeDxPerDz ?? 0;
      const rightUpperSlope = bay.rightJoint.upperColSlopeDxPerDz ?? 0;
      bayDesign = {
        ...bayDesign,
        leftColLowerSlope: leftLowerSlope,
        leftColUpperSlope: leftUpperSlope,
        rightColLowerSlope: rightLowerSlope,
        rightColUpperSlope: rightUpperSlope,
        leftContinues: bayDesign.leftContinues ?? (bi > 0 || chainLeftContinues),
        rightContinues: bayDesign.rightContinues ?? (bi < rawBays.length - 1 || chainRightContinues),
      };
      if (jointSupports.length === 0) {
        jointSupports.push(bay.leftJoint.hasColumn);
        jointLabels.push(bay.leftJoint.columnLabel);
        jointCoords.push(bay.leftNode);
        jointWidthsCm.push(leftColW);
        jointLowerSlopes.push(leftLowerSlope);
        jointUpperSlopes.push(leftUpperSlope);
      }
      bays.push(bayDesign);
      jointSupports.push(bay.rightJoint.hasColumn);
      jointLabels.push(bay.rightJoint.columnLabel);
      jointCoords.push(bay.rightNode);
      jointWidthsCm.push(rightColW);
      jointLowerSlopes.push(rightLowerSlope);
      jointUpperSlopes.push(rightUpperSlope);
    }
  }

  const jointAxisLabels = resolveBeamJointAxisLabels(model, jointCoords, jointSupports, ux, uy);
  for (let bi = 0; bi < bays.length; bi++) {
    bays[bi] = {
      ...bays[bi],
      leftColAxisLabel: jointAxisLabels[bi] ?? null,
      rightColAxisLabel: jointAxisLabels[bi + 1] ?? null,
    };
  }

  const activeBay =
    bays.find(
      (b) => b.frameId === activeFrameId || b.mergedFrameIds?.includes(activeFrameId)
    ) ||
    bays[0] ||
    null;

  return {
    bays,
    activeBay,
    jointSupports,
    jointLabels,
    jointAxisLabels,
    jointCoords,
    jointWidthsCm,
    jointLowerSlopes,
    jointUpperSlopes,
    leftContinues: chainLeftContinues,
    rightContinues: chainRightContinues,
  };
}

/**
 * Build deduplicated column-to-column beam designs for a story scope (or entire model)
 * so consolidated beam cross-section sheets & batch DXF exports also follow the
 * column-to-column clear span Ln & merged rebar principle without duplicating sub-segments.
 */
export function buildMergedStoryBeamDesigns(
  model: StructuralModel,
  beamFrames: FrameDef[],
  activeResults: CaseResults | null | undefined,
  rebarSourceMode: 'code' | 'recalc' | 'midas',
  params: ConcreteDesignParams,
  midasSortMode: MidasRebarSortMode = 'property'
): BeamRebarDesignResult[] {
  const visitedFrameIds = new Set<string>();
  const results: BeamRebarDesignResult[] = [];
  const allowedIds = new Set(beamFrames.map((f) => f.id));

  for (const fr of beamFrames) {
    if (visitedFrameIds.has(fr.id)) continue;
    const chain = findContinuousBeamChain(model, fr);
    const chainRes = buildColumnToColumnBeamChain(
      model,
      chain,
      fr.id,
      activeResults,
      rebarSourceMode,
      params,
      midasSortMode
    );

    for (const bay of chainRes.bays) {
      const bayIds = bay.mergedFrameIds && bay.mergedFrameIds.length > 0 ? bay.mergedFrameIds : [bay.frameId];
      for (const id of bayIds) visitedFrameIds.add(id);
      if (bayIds.some((id) => allowedIds.has(id))) {
        results.push(bay);
      }
    }
    visitedFrameIds.add(fr.id);
  }

  return results;
}

export interface BeamElevationRowData {
  story: string;
  elevation: number;
  isTopStory: boolean;
  isActiveStory: boolean;
  spans: BeamRebarDesignResult[];
  jointSupports: boolean[];
  jointLabels: Array<string | null>;
  /** Crossing structural grid axis IDs at each column joint (e.g. 'X1', 'X2', 'Y1', 'Y1/Y5') */
  jointAxisLabels?: Array<string | null>;
  jointWidthsCm: number[];
  /** In-plane lower column slopes (dx/dz downward) per joint; 0 = vertical */
  jointLowerSlopes?: number[];
  /** In-plane upper column slopes (dx/dz upward) per joint; 0 = vertical */
  jointUpperSlopes?: number[];
  /** True when another beam continues beyond the leftmost displayed column */
  leftContinues?: boolean;
  /** True when another beam continues beyond the rightmost displayed column */
  rightContinues?: boolean;
}

export function isTopRoofStory(story: string, storyOrder?: string[]): boolean {
  const trimmed = story.trim();
  if (/^(rf|roof|r\d*f?)$/i.test(trimmed)) return true;
  if (storyOrder && storyOrder.length > 0 && storyOrder[storyOrder.length - 1] === story) {
    return true;
  }
  return false;
}

/**
 * Find continuous beam chains on the same planar grid axis across all stories,
 * ordered top-story-first (e.g. Roof -> 4F -> 3F) for classic multi-story Taiwan CAD
 * beam longitudinal elevation drawings.
 */
export function buildStackedBeamElevationRows(
  model: StructuralModel,
  activeFrame: FrameDef,
  activeResults: CaseResults | null | undefined,
  rebarSourceMode: 'code' | 'recalc' | 'midas',
  params: ConcreteDesignParams,
  maxRows = 3,
  midasSortMode: MidasRebarSortMode = 'property'
): BeamElevationRowData[] {
  if (activeFrame.type !== 'beam') return [];

  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const nI = nodeMap.get(activeFrame.nodeI);
  const nJ = nodeMap.get(activeFrame.nodeJ);
  if (!nI || !nJ) return [];

  const dx0 = nJ.x - nI.x;
  const dy0 = nJ.y - nI.y;
  const len0 = Math.hypot(dx0, dy0);
  if (len0 < 1e-4) return [];

  let ux = dx0 / len0;
  let uy = dy0 / len0;
  if (ux < -0.02 || (Math.abs(ux) <= 0.02 && uy < 0)) {
    ux = -ux;
    uy = -uy;
  }
  // Unit normal perpendicular to the beam line in plan
  const nx = -uy;
  const ny = ux;
  const refMidX = (nI.x + nJ.x) / 2;
  const refMidY = (nI.y + nJ.y) / 2;
  const refProj = refMidX * ux + refMidY * uy;
  const refOffset = refMidX * nx + refMidY * ny;

  // Sort stories highest elevation first (Roof -> ... -> 1F)
  const storyElevMap = new Map<string, number>();
  model.stories.forEach((s) => storyElevMap.set(s.name, s.elevation));
  const topElevation =
    model.stories.length > 0
      ? Math.max(...model.stories.map((s) => s.elevation))
      : (nI.z + nJ.z) / 2;

  const sortedStories = [...model.stories].sort((a, b) => b.elevation - a.elevation);
  const seenStories = new Set<string>();
  const orderedStories: Array<{ name: string; elevation: number }> = [];
  for (const st of sortedStories) {
    if (!seenStories.has(st.name)) {
      seenStories.add(st.name);
      orderedStories.push({ name: st.name, elevation: st.elevation });
    }
  }
  if (!seenStories.has(activeFrame.story)) {
    orderedStories.push({
      name: activeFrame.story,
      elevation: (nI.z + nJ.z) / 2,
    });
    orderedStories.sort((a, b) => b.elevation - a.elevation);
  }

  const allRows: BeamElevationRowData[] = [];

  for (const st of orderedStories) {
    let seed: FrameDef | null = null;
    if (st.name === activeFrame.story) {
      seed = activeFrame;
    } else {
      let bestScore = Infinity;
      for (const f of model.frames) {
        if (f.type !== 'beam' || f.story !== st.name) continue;
        const fI = nodeMap.get(f.nodeI);
        const fJ = nodeMap.get(f.nodeJ);
        if (!fI || !fJ) continue;
        const fdx = fJ.x - fI.x;
        const fdy = fJ.y - fI.y;
        const fLen = Math.hypot(fdx, fdy);
        if (fLen < 1e-4) continue;
        const dot = Math.abs((fdx / fLen) * ux + (fdy / fLen) * uy);
        if (dot < 0.94) continue;
        const fMidX = (fI.x + fJ.x) / 2;
        const fMidY = (fI.y + fJ.y) / 2;
        const perpDist = Math.abs(fMidX * nx + fMidY * ny - refOffset);
        if (perpDist > 0.35) continue;
        const alongDist = Math.abs(fMidX * ux + fMidY * uy - refProj);
        const score = perpDist * 10 + alongDist;
        if (score < bestScore) {
          bestScore = score;
          seed = f;
        }
      }
    }

    if (!seed) continue;

    const chain = findContinuousBeamChain(model, seed);
    const merged = buildColumnToColumnBeamChain(
      model,
      chain,
      st.name === activeFrame.story ? activeFrame.id : seed.id,
      activeResults,
      rebarSourceMode,
      params,
      midasSortMode
    );
    if (merged.bays.length === 0) continue;

    const isTopStory =
      Math.abs(st.elevation - topElevation) < 0.05 || /^(rf|roof|r\d*f?)$/i.test(st.name.trim());

    allRows.push({
      story: st.name,
      elevation: st.elevation,
      isTopStory,
      isActiveStory: st.name === activeFrame.story,
      spans: merged.bays,
      jointSupports: merged.jointSupports,
      jointLabels: merged.jointLabels,
      jointAxisLabels: merged.jointAxisLabels,
      jointWidthsCm: merged.jointWidthsCm,
      jointLowerSlopes: merged.jointLowerSlopes,
      jointUpperSlopes: merged.jointUpperSlopes,
      leftContinues: merged.leftContinues,
      rightContinues: merged.rightContinues,
    });
  }

  if (maxRows <= 0 || allRows.length <= maxRows) {
    return allRows;
  }

  const activeIdx = Math.max(
    0,
    allRows.findIndex((r) => r.isActiveStory)
  );
  if (maxRows === 1) {
    return [allRows[activeIdx]];
  }
  // Keep active story visible along with adjacent upper/lower stories (e.g. Roof + 4F + 3F)
  const upperBefore = Math.floor((maxRows - 1) / 2);
  let start = Math.max(0, activeIdx - upperBefore);
  if (start + maxRows > allRows.length) {
    start = Math.max(0, allRows.length - maxRows);
  }
  return allRows.slice(start, start + maxRows);
}

/**
 * Computes Taiwan 112 Concrete Code (表 25.4.2.2) straight tension development length ld (cm),
 * rounded up to nearest 5 cm.
 * - Top bars (casting depth > 30 cm): psi_t = 1.3
 * - Bottom bars: psi_t = 1.0
 * - #6 (D19) and smaller: 0.15 * fy * psi_t / sqrt(fc') * db
 * - #7 (D22) and larger:  0.19 * fy * psi_t / sqrt(fc') * db
 */
export function calcTensionDevLengthCm(
  dbCm: number,
  fcKgfCm2: number,
  fyKgfCm2: number,
  isTopBar: boolean
): number {
  const fc = Math.max(210, fcKgfCm2 || 350);
  const fy = Math.max(2800, fyKgfCm2 || 4200);
  const psiT = isTopBar ? 1.3 : 1.0;
  const coeff = dbCm <= 1.92 ? 0.15 : 0.19;
  const raw = Math.max(30, ((coeff * fy * psiT) / Math.sqrt(fc)) * dbCm);
  return Math.ceil(raw / 5) * 5;
}

export interface GirderSpanCutoffPlan {
  lnCm: number;
  ldTopCm: number;
  ldBotCm: number;
  // Top rebar counts & cutoff geometry (MIDAS Gen / DShop + RC05 大梁鋼筋配置參考圖)
  topContCount: number;
  topLeftExtraCount: number;
  topRightExtraCount: number;
  hasLeftTopCut: boolean;
  hasRightTopCut: boolean;
  /** Draw curved downward cutoff hook on Top Layer 1 (yTop1) when L1 bar count or diameter reduces toward midspan */
  hasLeftTopL1Hook: boolean;
  hasRightTopL1Hook: boolean;
  /** Physical 2nd top layer presence strictly matching MIDAS Gen / design zone layers[1] > 0 */
  leftHasTopL2: boolean;
  midHasTopLayer2: boolean;
  rightHasTopL2: boolean;
  /** If true, left & right top cutoff bars meet in short span -> run continuously across span */
  topEndMergedAcrossSpan: boolean;
  /** Distance from left column face to top-left cutoff point (cm): max(0.30 Ln, 0.30 adjLn, ldTop) */
  topLeftCutCm: number;
  /** Distance from right column face to top-right cutoff point (cm) */
  topRightCutCm: number;
  // Bottom rebar counts & cutoff geometry (MIDAS Gen / DShop + RC05 大梁鋼筋配置參考圖)
  botContCount: number;
  /** Midspan extra positive-moment bars (mid > end), cut off at 0.125 Ln (ext) / 0.20 Ln (int) from column face */
  botMidExtraLeftCount: number;
  botMidExtraRightCount: number;
  hasLeftBotMidCut: boolean;
  hasRightBotMidCut: boolean;
  hasLeftBotMidL1Hook: boolean;
  hasRightBotMidL1Hook: boolean;
  /** Distance from left column face to midspan bottom cutoff point (cm) */
  botMidLeftCutFromColCm: number;
  /** Distance from right column face to midspan bottom cutoff point (cm) */
  botMidRightCutFromColCm: number;
  /** End extra bottom bars (end > mid by count, area, bar size, or layer 2), cut off at 0.125 Ln (ext) / 0.20 Ln (int) */
  botEndExtraLeftCount: number;
  botEndExtraRightCount: number;
  hasLeftBotEndCut: boolean;
  hasRightBotEndCut: boolean;
  hasLeftBotEndL1Hook: boolean;
  hasRightBotEndL1Hook: boolean;
  botEndMergedAcrossSpan: boolean;
  botEndLeftCutCm: number;
  botEndRightCutCm: number;
  /** Physical 2nd bottom layer presence strictly matching MIDAS Gen / design zone layers[1] > 0 */
  leftHasBotL2: boolean;
  midHasBotLayer2: boolean;
  rightHasBotL2: boolean;
  endHasBotLayer2: boolean;
  // Formatted longitudinal elevation leader flag labels (strictly matching physical layers from MIDAS Gen / design)
  topLeftLabels: string[];
  topMidLabels: string[];
  topRightLabels: string[];
  botLeftLabels: string[];
  botMidLabels: string[];
  botRightLabels: string[];
  topUniform: boolean;
  botUniform: boolean;
}

/**
 * Formats elevation leader-flag labels strictly faithful to the zone's actual physical layers
 * (e.g. MIDAS Gen End(I) Top 5-D25 L2=0 -> ['5-D25']; End(J) Top 5-D22 + 2-D22 -> ['5-D22', '2-D22']).
 */
function formatPhysicalZoneLabels(zone: BeamZoneRebar, side: 'top' | 'bot'): string[] {
  const bar1 = side === 'top' ? zone.topBar : zone.botBar;
  const bar2 = (side === 'top' ? zone.topBar2 : zone.botBar2) || bar1;
  const layers = side === 'top' ? zone.topLayers : zone.botLayers;
  const totalCount = side === 'top' ? zone.topCount : zone.botCount;
  if (layers && layers[1] > 0) {
    return [`${layers[0]}-${bar1.metricName}`, `${layers[1]}-${bar2.metricName}`];
  }
  return [`${totalCount}-${bar1.metricName}`];
}

/**
 * Computes girder bar cutoff lengths, physical Layer-1/Layer-2 tracks, curved cutoff hooks,
 * and longitudinal elevation leader labels based on MIDAS Gen rebar data and RC05 / DShop detailing rules.
 */
export function computeGirderCutoffPlan(
  spans: BeamRebarDesignResult[],
  jointSupports: boolean[],
  params?: Pick<ConcreteDesignParams, 'fc' | 'fy' | 'beamDetailing'>,
  continuations?: { leftContinues?: boolean; rightContinues?: boolean },
  beamKind: 'girder' | 'secondary' = 'girder'
): GirderSpanCutoffPlan[] {
  const nSpans = spans.length;
  const defaultFc = params?.fc ?? 350;
  const defaultFy = params?.fy ?? 4200;
  const ratios = getBeamDetailingRatios(params, beamKind);
  const { topOuterRatio: aRatio, topInnerRatio: bRatio, botOuterRatio: cRatio, botInnerRatio: dRatio } = ratios;

  return spans.map((sp, i) => {
    const fc = sp.fc ?? defaultFc;
    const fy = sp.fy ?? defaultFy;
    const lnCm = Math.max(sp.lengthCm, 100);
    const prevLnCm = i > 0 ? Math.max(spans[i - 1].lengthCm, 100) : lnCm;
    const nextLnCm = i < nSpans - 1 ? Math.max(spans[i + 1].lengthCm, 100) : lnCm;
    const leftIsInterior =
      (i > 0 && Boolean(jointSupports[i] ?? true)) ||
      (i === 0 && Boolean(continuations?.leftContinues ?? sp.leftContinues));
    const rightIsInterior =
      (i < nSpans - 1 && Boolean(jointSupports[i + 1] ?? true)) ||
      (i === nSpans - 1 && Boolean(continuations?.rightContinues ?? sp.rightContinues));

    const maxTopDb = Math.max(sp.zones.left.topBar.db, sp.zones.right.topBar.db);
    const maxBotDb = Math.max(sp.zones.left.botBar.db, sp.zones.mid.botBar.db, sp.zones.right.botBar.db);
    const ldTopCm = calcTensionDevLengthCm(maxTopDb, fc, fy, true);
    const ldBotCm = calcTensionDevLengthCm(maxBotDb, fc, fy, false);

    const L = sp.zones.left;
    const M = sp.zones.mid;
    const R = sp.zones.right;

    // Physical Layer-2 presence directly from MIDAS Gen / zone definition
    const leftHasTopL2 = L.topLayers[1] > 0;
    const midHasTopLayer2 = M.topLayers[1] > 0;
    const rightHasTopL2 = R.topLayers[1] > 0;
    const leftHasBotL2 = L.botLayers[1] > 0;
    const midHasBotLayer2 = M.botLayers[1] > 0;
    const rightHasBotL2 = R.botLayers[1] > 0;

    // --- TOP BARS (Negative moment ends vs. midspan continuous) ---
    const topContCount = Math.min(L.topCount, M.topCount, R.topCount);
    const topLeftExtraCount = Math.max(0, L.topCount - M.topCount);
    const topRightExtraCount = Math.max(0, R.topCount - M.topCount);

    // Detect end > mid by bar count, provided steel area (e.g. D25 vs D22), bar size, OR Layer 2
    const leftTopExceedsMid =
      L.topCount > M.topCount ||
      L.topProvided > M.topProvided + 0.05 ||
      L.topLayers[1] > M.topLayers[1];
    const rightTopExceedsMid =
      R.topCount > M.topCount ||
      R.topProvided > M.topProvided + 0.05 ||
      R.topLayers[1] > M.topLayers[1];

    // User-configurable top bar cutoff: exterior = a * Ln, interior = b * max(Ln_left, Ln_right), rounded up to 5 cm
    const rawTopLeftCut = leftIsInterior
      ? Math.max(bRatio * Math.max(prevLnCm, lnCm), 30)
      : Math.max(aRatio * lnCm, 30);
    const rawTopRightCut = rightIsInterior
      ? Math.max(bRatio * Math.max(lnCm, nextLnCm), 30)
      : Math.max(aRatio * lnCm, 30);

    let topLeftCutCm = Math.ceil(rawTopLeftCut / 5) * 5;
    let topRightCutCm = Math.ceil(rawTopRightCut / 5) * 5;

    // Prevent cutoff overlap in very short spans
    let topEndMergedAcrossSpan = false;
    if (leftTopExceedsMid && rightTopExceedsMid && topLeftCutCm + topRightCutCm >= lnCm * 0.92) {
      topEndMergedAcrossSpan = true;
    } else if (leftTopExceedsMid && !rightTopExceedsMid && topLeftCutCm >= lnCm * 0.85) {
      topEndMergedAcrossSpan = true;
    } else if (!leftTopExceedsMid && rightTopExceedsMid && topRightCutCm >= lnCm * 0.85) {
      topEndMergedAcrossSpan = true;
    }

    const maxSingleSideCut = Math.max(25, Math.floor((lnCm * 0.46) / 5) * 5);
    topLeftCutCm = Math.min(topLeftCutCm, maxSingleSideCut);
    topRightCutCm = Math.min(topRightCutCm, maxSingleSideCut);

    const hasLeftTopCut = leftTopExceedsMid && !topEndMergedAcrossSpan;
    const hasRightTopCut = rightTopExceedsMid && !topEndMergedAcrossSpan;
    const hasLeftTopL1Hook =
      hasLeftTopCut && (L.topLayers[0] > M.topLayers[0] || L.topBar.area > M.topBar.area + 0.05);
    const hasRightTopL1Hook =
      hasRightTopCut && (R.topLayers[0] > M.topLayers[0] || R.topBar.area > M.topBar.area + 0.05);

    // --- BOTTOM BARS ---
    const botContCount = Math.min(L.botCount, M.botCount, R.botCount);

    // Case A: Midspan bottom bars > End bottom bars (positive-moment extra midspan bars)
    const botMidExtraLeftCount = Math.max(0, M.botCount - L.botCount);
    const botMidExtraRightCount = Math.max(0, M.botCount - R.botCount);
    const midBotExceedsLeft =
      M.botCount > L.botCount ||
      M.botProvided > L.botProvided + 0.05 ||
      M.botLayers[1] > L.botLayers[1];
    const midBotExceedsRight =
      M.botCount > R.botCount ||
      M.botProvided > R.botProvided + 0.05 ||
      M.botLayers[1] > R.botLayers[1];

    const geomBotLeftCut = Math.ceil(Math.max((leftIsInterior ? dRatio : cRatio) * lnCm, 20) / 5) * 5;
    const geomBotRightCut = Math.ceil(Math.max((rightIsInterior ? dRatio : cRatio) * lnCm, 20) / 5) * 5;
    const botMidLeftCutCm = Math.min(geomBotLeftCut, maxSingleSideCut);
    const botMidRightCutCm = Math.min(geomBotRightCut, maxSingleSideCut);

    const hasLeftBotMidCut = midBotExceedsLeft && botMidLeftCutCm >= 20;
    const hasRightBotMidCut = midBotExceedsRight && botMidRightCutCm >= 20;
    const botMidLeftCutFromColCm = hasLeftBotMidCut ? botMidLeftCutCm : 0;
    const botMidRightCutFromColCm = hasRightBotMidCut ? botMidRightCutCm : 0;
    const hasLeftBotMidL1Hook =
      hasLeftBotMidCut && (M.botLayers[0] > L.botLayers[0] || M.botBar.area > L.botBar.area + 0.05);
    const hasRightBotMidL1Hook =
      hasRightBotMidCut && (M.botLayers[0] > R.botLayers[0] || M.botBar.area > R.botBar.area + 0.05);

    // Case B: End bottom bars > Midspan bottom bars (e.g. 3-D25 ends vs 3-D22 center, or extra seismic end bars)
    const botEndExtraLeftCount = Math.max(0, L.botCount - M.botCount);
    const botEndExtraRightCount = Math.max(0, R.botCount - M.botCount);
    const leftBotExceedsMid =
      !hasLeftBotMidCut &&
      (L.botCount > M.botCount ||
        L.botProvided > M.botProvided + 0.05 ||
        L.botLayers[1] > M.botLayers[1]);
    const rightBotExceedsMid =
      !hasRightBotMidCut &&
      (R.botCount > M.botCount ||
        R.botProvided > M.botProvided + 0.05 ||
        R.botLayers[1] > M.botLayers[1]);

    // User-configurable bottom end cutoff: c * Ln (exterior) / d * Ln (interior/continuing), rounded up to 5 cm
    let botEndLeftCutCm = Math.ceil(Math.max((leftIsInterior ? dRatio : cRatio) * lnCm, 20) / 5) * 5;
    let botEndRightCutCm = Math.ceil(Math.max((rightIsInterior ? dRatio : cRatio) * lnCm, 20) / 5) * 5;
    let botEndMergedAcrossSpan = false;
    if (leftBotExceedsMid && rightBotExceedsMid && botEndLeftCutCm + botEndRightCutCm >= lnCm * 0.92) {
      botEndMergedAcrossSpan = true;
    }
    botEndLeftCutCm = Math.min(botEndLeftCutCm, maxSingleSideCut);
    botEndRightCutCm = Math.min(botEndRightCutCm, maxSingleSideCut);

    const hasLeftBotEndCut = leftBotExceedsMid && !botEndMergedAcrossSpan;
    const hasRightBotEndCut = rightBotExceedsMid && !botEndMergedAcrossSpan;
    const hasLeftBotEndL1Hook =
      hasLeftBotEndCut && (L.botLayers[0] > M.botLayers[0] || L.botBar.area > M.botBar.area + 0.05);
    const hasRightBotEndL1Hook =
      hasRightBotEndCut && (R.botLayers[0] > M.botLayers[0] || R.botBar.area > M.botBar.area + 0.05);

    // Leader flag labels strictly matching MIDAS Gen physical layers
    const topLeftLabels = formatPhysicalZoneLabels(L, 'top');
    const topMidLabels = formatPhysicalZoneLabels(M, 'top');
    const topRightLabels = formatPhysicalZoneLabels(R, 'top');
    const botLeftLabels = formatPhysicalZoneLabels(L, 'bot');
    const botMidLabels = formatPhysicalZoneLabels(M, 'bot');
    const botRightLabels = formatPhysicalZoneLabels(R, 'bot');

    const topUniform =
      L.topCount === M.topCount &&
      M.topCount === R.topCount &&
      topLeftLabels.join('|') === topMidLabels.join('|') &&
      topMidLabels.join('|') === topRightLabels.join('|');
    const botUniform =
      L.botCount === M.botCount &&
      M.botCount === R.botCount &&
      botLeftLabels.join('|') === botMidLabels.join('|') &&
      botMidLabels.join('|') === botRightLabels.join('|');

    return {
      lnCm,
      ldTopCm,
      ldBotCm,
      topContCount,
      topLeftExtraCount,
      topRightExtraCount,
      hasLeftTopCut,
      hasRightTopCut,
      hasLeftTopL1Hook,
      hasRightTopL1Hook,
      leftHasTopL2,
      midHasTopLayer2,
      rightHasTopL2,
      topEndMergedAcrossSpan,
      topLeftCutCm,
      topRightCutCm,
      botContCount,
      botMidExtraLeftCount,
      botMidExtraRightCount,
      hasLeftBotMidCut,
      hasRightBotMidCut,
      hasLeftBotMidL1Hook,
      hasRightBotMidL1Hook,
      botMidLeftCutFromColCm,
      botMidRightCutFromColCm,
      botEndExtraLeftCount,
      botEndExtraRightCount,
      hasLeftBotEndCut,
      hasRightBotEndCut,
      hasLeftBotEndL1Hook,
      hasRightBotEndL1Hook,
      botEndMergedAcrossSpan,
      botEndLeftCutCm,
      botEndRightCutCm,
      leftHasBotL2,
      midHasBotLayer2,
      rightHasBotL2,
      endHasBotLayer2: leftHasBotL2 && rightHasBotL2,
      topLeftLabels,
      topMidLabels,
      topRightLabels,
      botLeftLabels,
      botMidLabels,
      botRightLabels,
      topUniform,
      botUniform,
    };
  });
}

interface ParsedBeamSectionMemberKey {
  prefixGroup: number; // 0: Girder (G/FG/...), 1: Uppercase Beam (B/FB/...), 2: Secondary (b/SB/sb/...), 3: Other
  prefix: string;
  secNum: number;
  secRaw: string;
  memberNum: number;
}

function parseBeamSectionAndMemberKey(beam: BeamRebarDesignResult): ParsedBeamSectionMemberKey {
  const firstPart = (beam.label || '').split('+')[0].trim();
  // Pattern: "<sectionName>-<memberId>" (e.g. "G2-159", "B1-163", "b1-164")
  const hyphenMatch = firstPart.match(/^(.+?)-(\d+)$/);
  const secRaw = hyphenMatch ? hyphenMatch[1].trim() : firstPart;
  let memberNum = hyphenMatch ? Number(hyphenMatch[2]) : Number.NaN;

  if (!Number.isFinite(memberNum)) {
    const fidMatch = String(beam.frameId || '').match(/(\d+)/);
    memberNum = fidMatch ? Number(fidMatch[1]) : Number.MAX_SAFE_INTEGER;
  }

  // Split section token into alphabetical prefix + numeric index (e.g. "G2" -> "G", 2; "b1" -> "b", 1)
  const secMatch = secRaw.match(/^([A-Za-z]+)(\d*)$/);
  const prefix = secMatch ? secMatch[1] : secRaw;
  const secNum = secMatch && secMatch[2] ? Number(secMatch[2]) : Number.MAX_SAFE_INTEGER;

  let prefixGroup = 3;
  if (/^(?:G|FG|RG|WG|TG|CG)$/.test(prefix)) {
    prefixGroup = 0;
  } else if (/^(?:B|FB|RB|WB|TB|CB)$/.test(prefix)) {
    prefixGroup = 1;
  } else if (/^(?:b|sb|SB|fb|rb|sub|SUB)$/.test(prefix)) {
    prefixGroup = 2;
  }

  return { prefixGroup, prefix, secNum, secRaw, memberNum };
}

/**
 * Deterministic structural comparator for beam cross-section schedules:
 * 1) Story (preserving storyOrder),
 * 2) Section type & name (case-sensitive: G1..Gn -> B1..Bn -> b1..bn, then b×h dimensions),
 * 3) Numeric member/element ID (桿件編號).
 */
export function compareBeamDesignsBySectionAndMember(
  a: BeamRebarDesignResult,
  b: BeamRebarDesignResult,
  storyRank?: Map<string, number>
): number {
  if (a.story !== b.story) {
    const ra = storyRank?.get(a.story);
    const rb = storyRank?.get(b.story);
    if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
    const cmpStory = a.story.localeCompare(b.story, undefined, { numeric: true, sensitivity: 'base' });
    if (cmpStory !== 0) return cmpStory;
  }

  const ka = parseBeamSectionAndMemberKey(a);
  const kb = parseBeamSectionAndMemberKey(b);

  if (ka.prefixGroup !== kb.prefixGroup) return ka.prefixGroup - kb.prefixGroup;
  if (ka.prefix !== kb.prefix) {
    return ka.prefix < kb.prefix ? -1 : 1;
  }
  if (ka.secNum !== kb.secNum) return ka.secNum - kb.secNum;
  if (ka.secRaw !== kb.secRaw) {
    const cmpSec = ka.secRaw.localeCompare(kb.secRaw, undefined, { numeric: true, sensitivity: 'variant' });
    if (cmpSec !== 0) return cmpSec;
  }
  if (a.b !== b.b) return a.b - b.b;
  if (a.h !== b.h) return a.h - b.h;
  if (ka.memberNum !== kb.memberNum) return ka.memberNum - kb.memberNum;

  const cmpLabel = a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'variant' });
  if (cmpLabel !== 0) return cmpLabel;
  return a.frameId.localeCompare(b.frameId, undefined, { numeric: true });
}


