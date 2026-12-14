export type SteelDesignCode = 'TW_STEEL' | 'AISC_360';
export type SteelDesignMethod = 'LRFD' | 'ASD';
export type SteelUnitSystem = 'kN-m' | 'tf-m';
export type SteelSectionCategory = 'RH' | 'BH' | 'BOX' | 'PIPE' | 'C' | 'L' | 'WT';
export type SteelSubTab =
  | 'member'
  | 'rbs'
  | 'connection'
  | 'baseplate'
  | 'composite'
  | 'concentrated'
  | 'loadcomb'
  | 'conndetail'
  | 'theory'
  | 'saved';

export interface SteelMaterialGrade {
  id: string;
  name: string;
  standard: string;
  fyMpa: number;
  fuMpa: number;
  eMpa: number;
  gMpa: number;
  ry: number; // Expected yield stress factor (AISC 341 Table A3.1)
  rt: number; // Expected tensile strength factor
}

export interface SteelSectionCatalogItem {
  id: string;
  name: string;
  category: SteelSectionCategory;
  /** Overall depth d / H (mm) */
  dMm: number;
  /** Flange width bf / B (mm) */
  bfMm: number;
  /** Web thickness tw (mm) — for BOX, wall thickness t */
  twMm: number;
  /** Flange thickness tf (mm) — for BOX, wall thickness t */
  tfMm: number;
  /** Fillet / corner radius r (mm) */
  rMm: number;
}

export interface ComputedSectionProps {
  name: string;
  category: SteelSectionCategory;
  dMm: number;
  bfMm: number;
  twMm: number;
  tfMm: number;
  rMm: number;
  /** Gross area (mm²) */
  areaMm2: number;
  /** Unit weight (kg/m) */
  weightKgPerM: number;
  /** Strong-axis moment of inertia (mm⁴) */
  ixMm4: number;
  /** Weak-axis moment of inertia (mm⁴) */
  iyMm4: number;
  /** Strong-axis elastic section modulus (mm³) */
  sxMm3: number;
  /** Weak-axis elastic section modulus (mm³) */
  syMm3: number;
  /** Strong-axis plastic section modulus (mm³) */
  zxMm3: number;
  /** Weak-axis plastic section modulus (mm³) */
  zyMm3: number;
  /** Radius of gyration x (mm) */
  rxMm: number;
  /** Radius of gyration y (mm) */
  ryMm: number;
  /** Torsional constant J (mm⁴) */
  jMm4: number;
  /** Warping constant Cw (mm⁶) */
  cwMm6: number;
  /** Effective radius of gyration for LTB r_ts (mm) */
  rtsMm: number;
  /** Distance between flange centroids h_o (mm) */
  hoMm: number;
  /** Flange width-thickness ratio (b/t) */
  flangeSlenderness: number;
  /** Web width-thickness ratio (h/tw) */
  webSlenderness: number;
}

export interface BoltGradeSpec {
  id: string;
  name: string;
  standard: string;
  fntMpa: number; // Nominal tensile stress (MPa)
  fnvMpa: number; // Nominal shear stress (threads excluded / standard) (MPa)
  fnvThreadsInMpa: number; // Nominal shear stress (threads included) (MPa)
  proofStressMpa: number; // Min pretension Tb = 0.70 * Fu * Ab
}

export interface WeldElectrodeSpec {
  id: string;
  name: string;
  fexxMpa: number;
}

export interface AnchorRodGradeSpec {
  id: string;
  name: string;
  standard: string;
  fyMpa: number;
  fuMpa: number;
}

/** 1. Member PMM + LTB Input */
export interface SteelMemberInput {
  sectionId: string;
  useCustomSection: boolean;
  customCategory: SteelSectionCategory;
  customD: number;
  customBf: number;
  customTw: number;
  customTf: number;
  customR: number;
  materialId: string;
  /** Axial force (kN, positive = compression, negative = tension) */
  puKN: number;
  /** Major-axis moment (kN-m) */
  muxKNm: number;
  /** Minor-axis moment (kN-m) */
  muyKNm: number;
  /** Major-axis shear (kN, resisted by web parallel to d) */
  vuxKN: number;
  /** Minor-axis shear (kN) */
  vuyKN: number;
  /** Unbraced length for compression x-axis Lx (m) */
  lxM: number;
  /** Effective length factor Kx */
  kx: number;
  /** Unbraced length for compression y-axis Ly (m) */
  lyM: number;
  /** Effective length factor Ky */
  ky: number;
  /** Unbraced length for torsional buckling Lz (m) */
  lzM: number;
  /** Unbraced length for lateral-torsional buckling Lb (m) */
  lbM: number;
  /** Lateral-torsional buckling modification factor Cb */
  cb: number;
  /** Seismic ductility requirement for width-thickness check */
  seismicDuctility: 'none' | 'md' | 'hd';
  // --- Taiwan LRFD Ch. 4–8 Extended Member Inputs (optional, backward-compatible) ---
  /** Factored torsion Tu (kN-m, >= 0, Ch. 8 §8.3) */
  tuKNm?: number;
  /** End moment ratio M1/M2 (-1.0 single curvature ~ +1.0 double curvature, §7.2.2 / §7.2.4 / §8.2) */
  momentRatioM1M2?: number;
  /** Auto-compute Cb from M1/M2 per TW LRFD §7.2.2 */
  autoCbFromM1M2?: boolean;
  /** Enable 2nd-order moment magnification B1* / B2 per TW LRFD §8.2 */
  enableSecondOrder?: boolean;
  /** Side-sway magnification factor B2 (>= 1.0, §8.2 式 8.2-4/5) */
  b2Factor?: number;
  /** Transverse load condition for B1 (§8.2) */
  transverseLoadCase?: 'none' | 'restrained' | 'unrestrained';
  /** Tension net-to-gross area ratio An/Ag (0.5 ~ 1.0, §4.2 & §5.2) */
  netAreaRatio?: number;
  /** Tension shear lag factor U (0.75 ~ 1.0, §4.3) */
  shearLagU?: number;
  /** Transverse web stiffener clear spacing a (m; 0 = unstiffened, §7.3.2 & §7.4) */
  stiffenerSpacingM?: number;
}

/** 2. Beam-Column Moment Connection (RBS / WUF-W) Input */
export interface SteelRbsInput {
  connectionType: 'RBS' | 'WUF_W';
  beamSectionId: string;
  beamMaterialId: string;
  columnSectionId: string;
  columnMaterialId: string;
  /** Clear span of beam L_clear (m) */
  beamClearSpanM: number;
  /** Story height above + below average H_story (m) */
  storyHeightM: number;
  /** Double-sided (interior) or single-sided (exterior) joint */
  jointSide: 'interior' | 'exterior';
  /** Gravity factored shear at RBS plastic hinge V_gravity (kN) */
  vGravityKN: number;
  /** Column axial compression load Pu_col (kN) */
  colAxialPuKN: number;
  /** RBS cut start distance from column face a (mm) */
  rbsAMm: number;
  /** RBS cut length b (mm) */
  rbsBMm: number;
  /** RBS cut depth c (mm) */
  rbsCMm: number;
  /** Continuity plate / internal diaphragm thickness (mm) */
  continuityPlateThicknessMm: number;
  /** Doubler plate thickness (mm, 0 if none) */
  doublerPlateThicknessMm: number;
  /** Web shear connection type */
  webConnType: 'CJP' | 'BOLTED';
  /** Web shear bolt grade if BOLTED */
  webBoltGradeId: string;
  webBoltDiaMm: number;
  webBoltCount: number;
}

/** 3. Shear Tab, High-Strength Bolt Group & Fillet Weld Input */
export type BoltLayoutMode = 'grid' | 'staggered' | 'custom';

export interface CustomBoltCoord {
  id: string;
  /** Horizontal distance from column weld face / plate left edge (mm, right+) */
  xMm: number;
  /** Vertical coordinate relative to plate vertical center (mm, up+) */
  yMm: number;
}

export interface SteelConnectionInput {
  /** Factored vertical shear Vu (kN) */
  vuKN: number;
  /** Factored axial tension Nu (kN, >= 0) */
  nuKN: number;
  /** Shear eccentricity ex from bolt group centroid (mm) */
  eccentricityMm: number;
  /** Bolt specification */
  boltGradeId: string;
  boltDiaMm: number;
  boltThreadsInShearPlane: boolean;
  shearPlanes: 1 | 2;
  /** Slip-critical check */
  checkSlipCritical: boolean;
  fayingSurfaceClass: 'A' | 'B';
  /** Bolt layout mode (default 'grid' for backward compatibility) */
  layoutMode?: BoltLayoutMode;
  /** Bolt pattern (used in 'grid' and 'staggered' modes, and as generator template) */
  boltRows: number;
  boltCols: number;
  pitchMm: number;
  gageMm: number;
  edgeDistVertMm: number;
  edgeDistHorizMm: number;
  /** Staggered pattern vertical shift for alternating columns (mm, default pitchMm / 2) */
  staggerOffsetMm?: number;
  /** In staggered mode, trim 1 bolt on odd columns for symmetric quincunx (default true when rows>=2) */
  staggerTrimOddCols?: boolean;
  /** Custom bolt coordinates in plate-local frame (used when layoutMode === 'custom') */
  customBolts?: CustomBoltCoord[];
  /** Optional explicit plate dimensions in custom mode (mm) */
  customPlateWidthMm?: number;
  customPlateHeightMm?: number;
  /** Shear tab plate */
  plateMaterialId: string;
  plateThicknessMm: number;
  /** Fillet weld connecting shear tab to column/support */
  weldElectrodeId: string;
  weldLegMm: number;
  weldSides: 1 | 2;
  weldLengthMm: number;
  weldLoadAngleDeg: number; // 0 = longitudinal, 90 = transverse
}

/** 4. Column Base Plate & Anchor Rod Input */
export interface SteelBasePlateInput {
  columnSectionId: string;
  /** Factored axial load Pu (kN, positive = compression) */
  puKN: number;
  /** Factored bending moment Mu (kN-m) */
  muKNm: number;
  /** Factored base shear Vu (kN) */
  vuKN: number;
  /** Base plate dimensions N (parallel to bending depth) x B (width) x tp (mm) */
  plateNMm: number;
  plateBMm: number;
  plateThicknessMm: number;
  plateMaterialId: string;
  /** Concrete pedestal dimensions N2 x B2 (mm) and compressive strength fc' (MPa) */
  pedestalNMm: number;
  pedestalBMm: number;
  concreteFcMpa: number;
  /** Anchor rods */
  anchorGradeId: string;
  anchorDiaMm: number;
  /** Total anchor rods (symmetric, half on tension side) */
  anchorTotalCount: number;
  /** Distance from plate edge to tension anchor centerline e_edge (mm) */
  anchorEdgeDistMm: number;
  /** Embedment depth hef (mm) */
  anchorEmbedmentMm: number;
  /** Friction coefficient for shear transfer (typically 0.40 - 0.55) */
  frictionCoeff: number;
}

export interface SteelDesignModel {
  title: string;
  description: string;
  designCode?: SteelDesignCode;
  designMethod: SteelDesignMethod;
  unitSystem: SteelUnitSystem;
  subTab: 'member' | 'rbs' | 'connection' | 'baseplate';
  member: SteelMemberInput;
  rbs: SteelRbsInput;
  connection: SteelConnectionInput;
  baseplate: SteelBasePlateInput;
}

export interface SteelCheckItem {
  id: string;
  title: string;
  codeRef: string;
  demand: string;
  capacity: string;
  ratio: number;
  pass: boolean;
  note?: string;
}

export interface SteelMemberResult {
  section: ComputedSectionProps;
  material: SteelMaterialGrade;
  designCode: SteelDesignCode;
  designMethod: SteelDesignMethod;
  // Width-thickness classification
  flangeClass: 'Compact' | 'Noncompact' | 'Slender';
  webClass: 'Compact' | 'Noncompact' | 'Slender';
  flangeLambdaP: number;
  flangeLambdaR: number;
  webLambdaP: number;
  webLambdaR: number;
  seismicDuctilityOk: boolean;
  seismicLimitFlange: number | null;
  seismicLimitWeb: number | null;
  // Compression (Ch. E)
  klRx: number;
  klRy: number;
  feX: number;
  feY: number;
  feZ: number;
  fcrMpa: number;
  governingBucklingMode: string;
  pnKN: number;
  pcKN: number; // Design (phi*Pn) or Allowable (Pn/Omega)
  // Flexure Major X & LTB (Ch. F)
  mpXKNm: number;
  lpM: number;
  lrM: number;
  ltbZone: 'Plastic' | 'Inelastic LTB' | 'Elastic LTB';
  mnLtbKNm: number;
  mnFlbKNm: number;
  mnxKNm: number;
  mcxKNm: number;
  // Flexure Minor Y (Ch. F6/F7)
  mnyKNm: number;
  mcyKNm: number;
  // Shear (Ch. G)
  cv1: number;
  vnxKN: number;
  vcxKN: number;
  vnyKN: number;
  vcyKN: number;
  // PMM Interaction (Ch. H1)
  axialRatio: number;
  flexXRatio: number;
  flexYRatio: number;
  shearXRatio: number;
  shearYRatio: number;
  pmmFormula: 'H1-1a' | 'H1-1b';
  pmmRatio: number;
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
  // Curves for SVG charts
  ltbCurve: Array<{ lbM: number; mcKNm: number }>;
  pmCurve: Array<{ mxKNm: number; pKN: number }>;
  // Taiwan LRFD Ch. 4–8 Extended Results
  effectiveCb?: number;
  lpdM?: number;
  b1x?: number;
  b1y?: number;
  muxAmplifiedKNm?: number;
  muyAmplifiedKNm?: number;
  torsionCapKNm?: number;
  torsionRatio?: number;
  webKv?: number;
  stiffenerReqIcm4?: number;
}

export interface SteelRbsResult {
  beamSection: ComputedSectionProps;
  beamMaterial: SteelMaterialGrade;
  colSection: ComputedSectionProps;
  colMaterial: SteelMaterialGrade;
  // RBS geometry
  aMinMm: number;
  aMaxMm: number;
  bMinMm: number;
  bMaxMm: number;
  cMinMm: number;
  cMaxMm: number;
  geomOk: boolean;
  cutRadiusMm: number;
  shMm: number; // Distance from column face to plastic hinge = a + b/2
  lhM: number; // Distance between plastic hinges
  zRbsMm3: number;
  // Moment & Shear Demands (AISC 358 §5.8)
  cpr: number;
  mprKNm: number; // Probable max moment at RBS
  vRbsKN: number; // Shear at RBS
  mfKNm: number; // Probable moment at column face
  mpeBeamKNm: number; // Expected plastic moment of full beam section (Ry * Fy * Zx)
  columnFaceRatio: number; // Mf / (phi_d * Mpe)
  // Strong Column Weak Beam (AISC 341 E3.4a)
  sumMpcKNm: number;
  sumMpbKNm: number;
  scwbRatio: number; // sumMpc / sumMpb (must be > 1.0)
  scwbOk: boolean;
  // Panel Zone Shear (AISC 360 J10.6)
  pzDemandVuKN: number;
  pzCapacityVcKN: number;
  pzRatio: number;
  // Continuity plate
  minContinuityPlateMm: number;
  continuityPlateOk: boolean;
  // Web shear connection
  webConnCapacityKN: number;
  webConnRatio: number;
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
}

export interface BoltForcePoint {
  id: string;
  row: number;
  col: number;
  /** Centroid-relative horizontal coordinate dx (mm, right+) */
  xMm: number;
  /** Centroid-relative vertical coordinate dy (mm, up+) */
  yMm: number;
  /** Plate-local horizontal coordinate from left weld edge (mm, right+) */
  plateXMm: number;
  /** Plate-local vertical coordinate from plate horizontal centerline (mm, up+) */
  plateYMm: number;
  vxKN: number;
  vyKN: number;
  resultantKN: number;
  utilization: number;
}

export interface SteelConnectionResult {
  boltGrade: BoltGradeSpec;
  plateMaterial: SteelMaterialGrade;
  weldElectrode: WeldElectrodeSpec;
  layoutMode: BoltLayoutMode;
  totalBolts: number;
  plateHeightMm: number;
  plateWidthMm: number;
  /** Bolt group centroid in plate-local frame (mm) */
  centroidXMm: number;
  centroidYMm: number;
  /** Polar moment of inertia sum(dx^2 + dy^2) (mm^2) */
  sumR2Mm2: number;
  // Per-bolt capacities
  abMm2: number;
  phiRnShearKN: number;
  phiRnBearingKN: number;
  phiRnSlipKN: number;
  phiRnBoltEffKN: number; // min(shear, bearing, slip if checked)
  phiRnTensionKN: number;
  // Eccentric bolt group forces (Elastic vector method)
  maxBoltShearKN: number;
  perBoltTensionKN: number;
  boltInteractionRatio: number;
  boltForces: BoltForcePoint[];
  // Spacing & edge checks
  minPitchMm: number;
  maxPitchMm: number;
  minEdgeMm: number;
  maxEdgeMm: number;
  minActualSpacingMm: number;
  maxActualSpacingMm: number;
  minActualEdgeMm: number;
  maxActualEdgeMm: number;
  geometryOk: boolean;
  // Shear tab plate checks
  plateGrossShearCapKN: number;
  plateNetShearCapKN: number;
  blockShearCapKN: number;
  // Fillet weld checks
  minWeldLegMm: number;
  maxWeldLegMm: number;
  weldLegOk: boolean;
  weldEffectiveThroatMm: number;
  weldCapKN: number;
  weldDemandKN: number;
  weldRatio: number;
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
}

export interface SteelBasePlateResult {
  colSection: ComputedSectionProps;
  plateMaterial: SteelMaterialGrade;
  anchorGrade: AnchorRodGradeSpec;
  // Geometry & bearing
  a1Mm2: number;
  a2Mm2: number;
  sqrtA2A1: number;
  fpMaxMpa: number;
  eccentricityMm: number;
  eCritMm: number;
  caseLabel: '純壓／同心受壓' | '小偏心受壓（全斷面受壓）' | '大偏心壓彎（錨栓受拉）';
  bearingLengthYMm: number;
  bearingStressMpa: number;
  bearingRatio: number;
  tensionForceTuKN: number;
  // Plate thickness
  mMm: number;
  nMm: number;
  lambdaNPrimeMm: number;
  xAnchorLeverMm: number;
  tpCompReqMm: number;
  tpTensReqMm: number;
  tpReqMm: number;
  plateThicknessRatio: number;
  // Anchor rods
  tensionAnchorCount: number;
  anchorAreaMm2: number;
  anchorTensCapTotalKN: number;
  concreteBreakoutCapKN: number;
  anchorTensRatio: number;
  frictionShearCapKN: number;
  anchorShearCapTotalKN: number;
  shearRatio: number;
  anchorInteractionRatio: number;
  governingRatio: number;
  overallPass: boolean;
  checks: SteelCheckItem[];
}

export interface SavedSteelRecord {
  id: string;
  name: string;
  notes?: string;
  updatedAt: number;
  model: SteelDesignModel;
  summary: {
    subTab: 'member' | 'rbs' | 'connection' | 'baseplate';
    designCode?: SteelDesignCode;
    designMethod: SteelDesignMethod;
    sectionLabel: string;
    metricLabel: string;
    pass: boolean;
  };
}
