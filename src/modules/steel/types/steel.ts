export type SteelDesignCode = 'TW_STEEL';
export type SteelDesignMethod = 'LRFD';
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
  ry: number; // 預期降伏強度係數（台灣鋼構規範第 13 章）
  rt: number; // 預期抗拉強度係數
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
  /** Plate edge finish per TW LRFD §10.3.12 Table 10.3-7 (default 'rolled') */
  plateEdgeType?: 'rolled' | 'sheared';
  /** Corrosion exposure per TW LRFD §10.3.13 (1)/(2) for max spacing (default 'painted') */
  corrosionCondition?: 'painted' | 'weathering';
  /** Fillet weld connecting shear tab to column/support */
  weldElectrodeId: string;
  weldLegMm: number;
  weldSides: 1 | 2;
  weldLengthMm: number;
  weldLoadAngleDeg: number; // 0 = longitudinal, 90 = transverse
}

export type BasePlateColumnOrientation = 'X' | 'Y';
export type BasePlateAnchorLayoutMode = 'two-side' | 'perimeter' | 'custom';
/** 台灣 LRFD §10.10.2 埋置物接觸面條件：grout_above(μ=0.55) / flush(μ=0.70) / embedded(μ=0.90) */
export type BasePlateContactType = 'grout_above' | 'flush' | 'embedded';
/** 台灣 LRFD §10.10.2 / 混凝土規範 §17.7 & §17.11 剪力傳遞方式：錨栓直接抗剪（不計摩擦）、摩擦＋錨栓抗剪、或配置剪力榫 */
export type BasePlateShearMode = 'anchor_only' | 'anchor_friction' | 'shear_lug';
/** 混凝土規範 §17.1.2 錨栓型式 */
export type AnchorInstallType =
  | 'cast_headed'
  | 'cast_hook'
  | 'cast_stud'
  | 'post_expansion_torque'
  | 'post_expansion_disp'
  | 'post_undercut'
  | 'post_screw'
  | 'post_adhesive';
/** 混凝土規範表 17.5.3b & 表 17.7.2.5.1 輔助鋼筋配置條件 */
export type AnchorSupplementaryReinf = 'none' | 'd13' | 'd13_stirrup100';
/** 黏結式錨栓使用環境（表 17.6.5.2.5） */
export type AnchorAdhesiveEnv = 'indoor_dry' | 'outdoor_wet';

export interface CustomAnchorCoord {
  id: string;
  /** Horizontal X coordinate from plate center (mm, -N/2 tension side to +N/2 compression side) */
  xMm: number;
  /** Vertical Y coordinate from plate center (mm, -B/2 bottom to +B/2 top) */
  yMm: number;
}

export interface AnchorForceDetail {
  id: string;
  xMm: number;
  yMm: number;
  tensionKN: number;
  shearXKN: number;
  shearYKN: number;
  shearResultantKN: number;
  steelInteractionRatio: number;
}

/** 混凝土結構設計規範 第十七章（表 17.5.2 & §17.8~17.11）單項強度檢核摘要 */
export interface ConcreteCh17ModeSummary {
  id: string;
  category: 'tension' | 'shear' | 'interaction' | 'geometry' | 'seismic' | 'shearlug';
  name: string;
  codeRef: string;
  applicable: boolean;
  phi: number;
  nominalKN?: number;
  designCapKN?: number;
  demandKN?: number;
  demandLabel: string;
  capacityLabel: string;
  ratio: number;
  pass: boolean;
  note: string;
}

/** 混凝土結構設計規範 第十七章完整錨栓分析結果 */
export interface ConcreteCh17AnchorResult {
  installType: AnchorInstallType;
  isCastIn: boolean;
  isDuctileSteel: boolean;
  concreteCracked: boolean;
  lambda: number;
  lambdaAConcrete: number;
  lambdaABond: number;
  supplementaryReinf: AnchorSupplementaryReinf;
  postInstallCategory: 1 | 2 | 3;
  seismicDesign: boolean;
  seismicTensionFactor: number; // 1.0 or 0.75 (§17.10.5.4)
  // Strength reduction factors φ (Tables 17.5.3a/b/c)
  phiSteelTens: number;
  phiSteelShear: number;
  phiConcBreakoutTens: number;
  phiConcBreakoutShear: number;
  phiPullout: number;
  phiPryout: number;
  // Geometric & pedestal parameters
  pedestalNMm: number;
  pedestalBMm: number;
  pedestalHeightMm: number;
  hefInputMm: number;
  hefEffectiveMm: number; // reduced per §17.6.2.1.2 if 3+ edges < 1.5*hef
  hefReducedByEdges: boolean;
  minSpacingMm: number;
  caMinMm: number;
  ca1XMm: number;
  ca1YMm: number;
  ca2XMm: number;
  ca2YMm: number;
  abrgMm2: number;
  futaMpa: number;
  // §17.6 Tension strengths (design φSn in kN)
  phiNsaSingleKN: number;
  aNcMm2: number;
  aNcoMm2: number;
  nbKN: number;
  psiEcN: number;
  psiEdN: number;
  psiCN: number;
  psiCpN: number;
  phiNcbgKN: number;
  /** §17.6.2 混凝土拉破強度完整中間參數（供與台灣 112 年混凝土規範逐項核對） */
  tensionBreakoutDetail: {
    isReferenceGroup: boolean;
    nTens: number;
    totalTensionKN: number;
    fcInputMpa: number;
    fcLimitMpa: number;
    fcEffMpa: number;
    edgeLeftMm: number;
    edgeRightMm: number;
    edgeBottomMm: number;
    edgeTopMm: number;
    tightEdgeCount: number;
    caMaxTightMm: number;
    tensMaxSpacingMm: number;
    hefInputMm: number;
    hefEffectiveMm: number;
    hefReducedByEdges: boolean;
    projSpanXMm: number;
    projSpanYMm: number;
    aNcRawUnionMm2: number;
    aNcCapMm2: number;
    aNcMm2: number;
    aNcoMm2: number;
    kc: number;
    useDeepCastFormula: boolean;
    lambdaA: number;
    nbKN: number;
    eNxMm: number;
    eNyMm: number;
    psiEcNx: number;
    psiEcNy: number;
    psiEcN: number;
    caMinTensMm: number;
    psiEdN: number;
    psiCN: number;
    cacMm: number;
    psiCpN: number;
    ncbgKN: number;
    phi: number;
    seismicFactor: number;
    phiNcbgKN: number;
    ratio: number;
  };
  psiCP: number;
  phiNpnSingleKN: number;
  sideFaceBlowoutApplicable: boolean;
  phiNsbgKN: number;
  adhesiveApplicable: boolean;
  cNaMm: number;
  aNaMm2: number;
  aNaoMm2: number;
  phiNbaSingleKN: number;
  phiNagKN: number;
  sustainedBondPass: boolean;
  // §17.7 Shear strengths (design φVn in kN)
  groutShearFactor: number; // 0.80 when grouted (§17.7.1.2.1), else 1.0
  phiVsaSingleKN: number;
  aVcXMm2: number;
  aVcoXMm2: number;
  vbXKN: number;
  phiVcbgXKN: number;
  aVcYMm2: number;
  aVcoYMm2: number;
  vbYKN: number;
  phiVcbgYKN: number;
  psiEdV: number;
  psiCV: number;
  psiHV: number;
  kcp: number;
  phiVcpgKN: number;
  // §17.8 Tension-Shear Interaction
  governingTensionRatio: number;
  governingTensionMode: string;
  governingShearRatio: number;
  governingShearMode: string;
  interactionIgnored: boolean; // true if RN <= 0.2 or RV <= 0.2 (§17.8.2)
  interactionSum: number; // RN + RV
  interactionRatio: number; // (RN + RV) / 1.2 or max(RN, RV)
  interactionPass: boolean;
  // §17.9 Splitting Geometry & §17.3 Design Limits
  minSpacingReqMm: number;
  minEdgeReqMm: number;
  minThicknessReqMm: number;
  geometryViolations: string[];
  geometryPass: boolean;
  designLimitViolations: string[];
  designLimitsPass: boolean;
  // §17.10 Seismic Ductility Check
  seismicDuctilityOk: boolean;
  seismicDuctilityNote: string;
  // §17.11 Shear Lug
  shearLugApplicable: boolean;
  shearLugAefMm2: number;
  shearLugPsiBrg: number;
  phiVbrgSlKN: number;
  phiVcbSlKN: number;
  shearLugGeomOk: boolean;
  shearLugRatio: number;
  // Structured Table 17.5.2 + §17.8~17.11 summary modes
  modes: ConcreteCh17ModeSummary[];
  governingRatio: number;
  overallPass: boolean;
}

/** 4. Column Base Plate & Anchor Rod Input */
export interface SteelBasePlateInput {
  columnSectionId: string;
  /** Column orientation on base plate: 'X' (0°, d along N/X) or 'Y' (90° rotated, bf along N/X) */
  columnOrientation?: BasePlateColumnOrientation;
  /** Factored axial load Pu (kN, positive = compression) */
  puKN: number;
  /** Factored X-direction bending moment Mux (kN-m, causes compression at +X / tension at -X) */
  muKNm: number;
  /** Factored Y-direction bending moment Muy (kN-m, causes compression at +Y / tension at -Y) */
  muyKNm?: number;
  /** Factored X-direction base shear Vux (kN) */
  vuKN: number;
  /** Factored Y-direction base shear Vuy (kN) */
  vuyKN?: number;
  /** Base plate dimensions N (X-dir, parallel to Mux) x B (Y-dir, parallel to Muy) x tp (mm) */
  plateNMm: number;
  plateBMm: number;
  plateThicknessMm: number;
  plateMaterialId: string;
  /** Concrete pedestal dimensions N2 x B2 x ha (mm) and compressive strength fc' (MPa) */
  pedestalNMm: number;
  pedestalBMm: number;
  /** Concrete pedestal / footing thickness ha (mm, per Concrete Code §17.7.2.6 & §17.9.4) */
  pedestalHeightMm?: number;
  concreteFcMpa: number;
  /** Lightweight concrete modification factor λ (1.0 normal, 0.85 sand-lightweight, 0.75 all-lightweight; §17.2.4) */
  concreteLambda?: number;
  /** Whether concrete is cracked at service load (§17.6.2.5 / §17.7.2.5; default true) */
  concreteCracked?: boolean;
  /** Anchor rods */
  anchorGradeId: string;
  anchorDiaMm: number;
  /** Anchor installation type per Concrete Code §17.1.2 (default 'cast_headed') */
  anchorInstallType?: AnchorInstallType;
  /** Supplementary reinforcement per Table 17.5.3b & Table 17.7.2.5.1 (default 'd13') */
  supplementaryReinf?: AnchorSupplementaryReinf;
  /** Post-installed anchor installation reliability category 1/2/3 (Table 17.5.3b/c; default 1) */
  postInstallCategory?: 1 | 2 | 3;
  /** Enable Concrete Code §17.10 seismic anchor design (default false) */
  seismicDesignCh17?: boolean;
  /** Hook clear extension eh (mm) for J/L bolts (§17.6.3.2.2b; default 4*da) */
  anchorHookEhMm?: number;
  /** Adhesive anchor environment (Table 17.6.5.2.5; default 'indoor_dry') */
  adhesiveEnv?: AnchorAdhesiveEnv;
  /** Sustained tension ratio Nua,s / Nua for adhesive anchors (§17.5.2.2; default 0.3) */
  sustainedTensionRatio?: number;
  /** Anchor arrangement mode (default 'two-side' for backward compatibility) */
  anchorLayoutMode?: BasePlateAnchorLayoutMode;
  /** Total anchor rods (legacy & two-side fallback) */
  anchorTotalCount: number;
  /** X-direction count per side (used in 'perimeter' mode) */
  anchorColsX?: number;
  /** Y-direction count per side (used in 'two-side' & 'perimeter' modes) */
  anchorRowsY?: number;
  /** Distance from plate edge to tension anchor centerline e_edge (mm, legacy default) */
  anchorEdgeDistMm: number;
  /** Independent X-direction anchor edge distance (mm, defaults to anchorEdgeDistMm) */
  anchorEdgeXMm?: number;
  /** Independent Y-direction anchor edge distance (mm, defaults to anchorEdgeDistMm) */
  anchorEdgeYMm?: number;
  /** Free custom anchor coordinates in plate-center frame (used when anchorLayoutMode === 'custom') */
  customAnchors?: CustomAnchorCoord[];
  /** Embedment depth hef (mm) */
  anchorEmbedmentMm: number;
  /** Friction coefficient for shear transfer (0.55 / 0.70 / 0.90 per TW LRFD §10.10.2) */
  frictionCoeff: number;
  /** Contact surface condition per TW LRFD §10.10.2 */
  contactSurfaceType?: BasePlateContactType;
  /** Whether threads are included in the shear plane (TW LRFD Table 10.3-2: 0.40Fu vs 0.50Fu) */
  anchorThreadsInShearPlane?: boolean;
  /** Shear transfer mechanism per TW LRFD §10.10.2 & Concrete Code §17.11 */
  shearTransferMode?: BasePlateShearMode;
  /** Shear lug embedment depth hsl below base plate (mm, used when shearTransferMode === 'shear_lug') */
  shearLugDepthMm?: number;
  /** Shear lug bearing width bsl (mm, used when shearTransferMode === 'shear_lug', default 300) */
  shearLugWidthMm?: number;
  /** Grout pad thickness tg (mm, default 50 when grout_above, else 0) */
  groutThicknessMm?: number;
  /** Non-shrink grout pad length along X at concrete contact face Ng (mm, default min(N + 2*tg, pedN) when tg > 0) */
  groutNMm?: number;
  /** Non-shrink grout pad width along Y at concrete contact face Bg (mm, default min(B + 2*tg, pedB) when tg > 0) */
  groutBMm?: number;
  /** 2D Plate FEM mesh density per side (16, 24, or 30; default 30) */
  femMeshSize?: 16 | 24 | 30;
  /** 2D Plate FEM mesh topology: 'smoothed_anchor' (anchor-conforming Laplacian Q4, midas-style) or 'structured' */
  femMeshType?: 'smoothed_anchor' | 'structured';
  /** 2D Plate FEM concrete contact model: 'rigid_contact' (linear bearing) or 'winkler' (compression-only elastic springs) */
  femSupportMode?: 'rigid_contact' | 'winkler';
  /** Optional user concrete subgrade reaction modulus ks (kgf/cm³) for Winkler mode; 0/undefined = auto Ec/ha */
  femWinklerKsKgfCm3?: number;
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
  pcKN: number; // Design strength (phi*Pn)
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
  pmmFormula: '式8.2-1a' | '式8.2-1b';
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
  // Moment & Shear Demands (台灣鋼構規範 §13.4.5)
  cpr: number;
  mprKNm: number; // Probable max moment at RBS
  vRbsKN: number; // Shear at RBS
  mfKNm: number; // Probable moment at column face
  mpeBeamKNm: number; // Expected plastic moment of full beam section (Ry * Fy * Zx)
  columnFaceRatio: number; // Mf / (phi_d * Mpe)
  // Strong Column Weak Beam (台灣鋼構規範 §13.4.3)
  sumMpcKNm: number;
  sumMpbKNm: number;
  scwbRatio: number; // sumMpc / sumMpb (must be > 1.0)
  scwbOk: boolean;
  // Panel Zone Shear (台灣鋼構規範 §13.4.4 / LRFD §11.2.7)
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

export interface SteelPlateFailurePathBolt {
  num: number;
  id: string;
  xMm: number;
  yMm: number;
}

export interface SteelPlateFailurePaths {
  dhMm: number;
  netHoleWidthMm: number;
  plateThicknessMm: number;
  governingMode: 'gross' | 'net' | 'block';
  grossShear: {
    xMm: number;
    yTopMm: number;
    yBotMm: number;
    lengthMm: number;
    agvMm2: number;
    phi: number;
    rnKN: number;
    capKN: number;
    ratio: number;
    pass: boolean;
    routeDesc: string;
  };
  netShear: {
    xMm: number;
    yTopMm: number;
    yBotMm: number;
    lengthMm: number;
    holeCount: number;
    bolts: SteelPlateFailurePathBolt[];
    anvMm2: number;
    phi: number;
    rnKN: number;
    capKN: number;
    ratio: number;
    pass: boolean;
    routeDesc: string;
  };
  blockShear: {
    xShearMm: number;
    yTopMm: number;
    yBotMm: number;
    xRightMm: number;
    lvMm: number;
    ltMm: number;
    shearHoleCount: number;
    tensionHoleCount: number;
    shearBolts: SteelPlateFailurePathBolt[];
    tensionBolts: SteelPlateFailurePathBolt[];
    agvMm2: number;
    anvMm2: number;
    agtMm2: number;
    antMm2: number;
    fuAntKN: number;
    shearRuptKN: number;
    branchTermKN: number;
    upperBoundKN: number;
    upperBoundGoverns: boolean;
    formulaCase: '10.4-3' | '10.4-4';
    eqNote: string;
    phi: number;
    rnKN: number;
    capKN: number;
    ratio: number;
    pass: boolean;
    shearRouteDesc: string;
    tensionRouteDesc: string;
  };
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
  edgeLeftMm: number;
  edgeRightMm: number;
  edgeTopMm: number;
  edgeBottomMm: number;
  minSpacingPair: { aId: string; bId: string; distMm: number } | null;
  maxSpacingPair: { aId: string; bId: string; distMm: number } | null;
  geomRatio: number;
  geomViolations: string[];
  geometryOk: boolean;
  // Shear tab plate checks
  plateGrossShearCapKN: number;
  plateNetShearCapKN: number;
  blockShearCapKN: number;
  plateFailurePaths: SteelPlateFailurePaths;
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

export interface BasePlateFemPeakPoint {
  val: number;
  xMm: number;
  yMm: number;
  minVal: number;
  maxVal: number;
}

export interface BasePlateFemContourGrid {
  nx: number;
  ny: number;
  xs: number[];
  ys: number[];
  /** True 2D mesh node X coordinates (mm), length (nx+1)*(ny+1), indexed by ix*(ny+1)+iy */
  nodeX: Float32Array;
  /** True 2D mesh node Y coordinates (mm), length (nx+1)*(ny+1), indexed by ix*(ny+1)+iy */
  nodeY: Float32Array;
  /** Element-level unaveraged moments (kN·m/m, matching midas 未提供依結點平均之單元內力值) */
  mxxRaw: Float32Array;
  myyRaw: Float32Array;
  mxyRaw: Float32Array;
  /** Element-level unaveraged transverse shear forces (kN/m, matching midas Vxx / Vyy) */
  vxxRaw: Float32Array;
  vyyRaw: Float32Array;
  /** Standard FEM nodal-averaged moments projected back to elements (kN·m/m) */
  mxxNodalAvg: Float32Array;
  myyNodalAvg: Float32Array;
  mxyNodalAvg: Float32Array;
  /** Standard FEM nodal-averaged transverse shears projected back to elements (kN/m) */
  vxxNodalAvg: Float32Array;
  vyyNodalAvg: Float32Array;
  /** Concrete bearing pressure q(x,y) >= 0 (MPa) */
  qMpa: Float32Array;
  /** Plate vertical deflection w(x,y) (mm) */
  wMm: Float32Array;
  /** 1 if element lies completely inside clamped column footprint, else 0 */
  clampedElem: Uint8Array;
  peaks: {
    mxxRaw: BasePlateFemPeakPoint;
    myyRaw: BasePlateFemPeakPoint;
    mxyRaw: BasePlateFemPeakPoint;
    vxxRaw: BasePlateFemPeakPoint;
    vyyRaw: BasePlateFemPeakPoint;
    mxxNodalAvg: BasePlateFemPeakPoint;
    myyNodalAvg: BasePlateFemPeakPoint;
    mxyNodalAvg: BasePlateFemPeakPoint;
    vxxNodalAvg: BasePlateFemPeakPoint;
    vyyNodalAvg: BasePlateFemPeakPoint;
    qMpa: BasePlateFemPeakPoint;
    wMm: BasePlateFemPeakPoint;
  };
}

export interface SteelBasePlateResult {
  colSection: ComputedSectionProps;
  columnOrientation: BasePlateColumnOrientation;
  anchorLayoutMode: BasePlateAnchorLayoutMode;
  anchors: CustomAnchorCoord[];
  anchorForces: AnchorForceDetail[];
  totalAnchorCount: number;
  effectiveTensionAnchorCount: number;
  effectiveFMm: number;
  plateMaterial: SteelMaterialGrade;
  anchorGrade: AnchorRodGradeSpec;
  // Biaxial loads & eccentricities
  muXKNm: number;
  muYKNm: number;
  vuXKN: number;
  vuYKN: number;
  vuResultantKN: number;
  isBiaxialMoment: boolean;
  eccentricityMm: number;
  eccentricityYMm: number;
  eCritMm: number;
  // Geometry & bearing (A1 = 無收縮水泥砂漿層與混凝土接觸面積；A2 = 依圖 R22.8.3.2 之 1:2 截頭錐面積)
  groutThicknessMm: number;
  groutNMm: number;
  groutBMm: number;
  a1Mm2: number;
  a2NMm: number;
  a2BMm: number;
  a2SpreadMm: number;
  a2Mm2: number;
  sqrtA2A1: number;
  fpMaxMpa: number;
  caseLabel: '純壓／同心受壓' | '小偏心受壓（全斷面受壓）' | '大偏心壓彎（錨栓受拉）';
  bearingLengthYMm: number;
  bearingLengthBMm: number;
  bearingStressMpa: number;
  bearingRatio: number;
  compressionAreaRatio: number;
  /** 支承接觸應力平面 s(x,y) = c0 + cx·x + cy·y ≥ 0（依右手定則決定受壓與受拉區） */
  bearingPlaneC0: number;
  bearingPlaneCx: number;
  bearingPlaneCy: number;
  tensionForceTuKN: number;
  maxSingleAnchorTensionKN: number;
  // Plate thickness
  mMm: number;
  nMm: number;
  lambdaNPrimeMm: number;
  xAnchorLeverMm: number;
  tpCompReqMm: number;
  tpTensReqMm: number;
  tpReqMm: number;
  plateThicknessRatio: number;
  // 2D Plate FEM results
  femMxxKNmPerM: number;
  femMyyKNmPerM: number;
  femMxyKNmPerM: number;
  femMPrincipalKNmPerM: number;
  femMDesignKNmPerM: number;
  femVxxKNPerM: number;
  femVyyKNPerM: number;
  femPlateCapKNmPerM: number;
  femMaxDeflectionMm: number;
  femMeshLabel: string;
  femMeshType: 'smoothed_anchor' | 'structured';
  femSupportMode: 'rigid_contact' | 'winkler';
  femWinklerKsNPerMm3: number;
  femWinklerIterations: number;
  femWinklerQMaxMpa: number;
  femWinklerBearingRatio: number;
  femContour: BasePlateFemContourGrid;
  // Anchor rods & Taiwan LRFD §10.10 analysis
  tensionAnchorCount: number;
  anchorAreaMm2: number;
  anchorTensionAreaAtMm2: number;
  perAnchorTensCapKN: number;
  anchorTensCapTotalKN: number;
  concreteConeProjAreaMm2: number;
  concreteConeStrengthMpa: number;
  concreteBreakoutCapKN: number;
  anchorSteelFuAtTotalKN: number;
  ductilityCheckOk: boolean;
  ductilityRatio: number;
  anchorTensRatio: number;
  // Shear & §10.10.2 embedment checks
  contactSurfaceType: BasePlateContactType;
  shearTransferMode: BasePlateShearMode;
  effectiveMu: number;
  frictionShearCapKN: number;
  residualShearKN: number;
  perAnchorShearKN: number;
  anchorShearFrictionCapKN: number;
  anchorDirectShearCapKN: number;
  anchorShearCapTotalKN: number;
  minPedestalEdgeDistMm: number;
  concreteEdgeShearCapKN: number;
  sideFaceBlowoutOk: boolean;
  shearLugEccentricMomentKNm: number;
  shearRatio: number;
  // Interaction checks (§10.3.4 Table 10.3-3 + §10.10.2(6) concrete cone)
  steelInteractionRatio: number;
  concreteInteractionRatio: number;
  anchorInteractionRatio: number;
  /** 台灣 112 年混凝土結構設計規範 第十七章（§17.1～§17.11）完整錨栓分析結果 */
  concreteCh17: ConcreteCh17AnchorResult;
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
