export type SupportType =
  | 'free'
  | 'fixed'
  | 'fixed_y'
  | 'pin'
  | 'roller_x'
  | 'roller_y'
  | 'guided_x'
  | 'guided_y';

/** Internal release condition at a member end or node joint */
export type MemberEndRelease =
  | 'rigid'       // 剛接（預設，傳遞 N, V, M）
  | 'semi_rigid'  // 半剛接（旋轉彈簧 k_θ，M = k_θ·Δθ）
  | 'hinge'       // 內鉸接（釋放 M=0，傳遞 N, V）
  | 'roller'      // 內滾接（釋放 N=0, M=0，僅傳遞剪力 V）
  | 'slide_shear' // 內剪力滑接（釋放 V=0，傳遞 N, M）
  | 'slide_axial'; // 內軸向滑接（釋放 N=0，傳遞 V, M）

export type NodeInternalJoint = MemberEndRelease;

export type UnitSystem = 'kN-m' | 'tf-m';

export type MemberLoadType = 'udl' | 'point' | 'moment' | 'uniform_moment' | 'linear';

export type LoadDirection =
  | 'global_y'
  | 'global_y_proj'
  | 'global_x'
  | 'global_x_proj'
  | 'local_perp';

export type QueryDof = 'ux' | 'uy' | 'theta';

export type FrameSolutionMethod =
  | 'slope_deflection'
  | 'moment_distribution'
  | 'direct_stiffness'
  | 'matrix_stiffness'
  | 'consistent_deformation'
  | 'least_work'
  | 'unit_load'
  | 'castigliano'
  | 'truss_joints'
  | 'truss_sections'
  | 'truss_loop'
  | 'truss_castigliano';

export interface FrameNode {
  id: string;
  x: number;
  y: number;
  support: SupportType;
  /** Internal joint connection form at this node (default: 'rigid') */
  internalJoint?: NodeInternalJoint;
  /** Rotational spring stiffness k_theta for internalJoint === 'semi_rigid' (kN*m/rad or tf*m/rad) */
  internalJointKtheta?: number;
  /** Horizontal axial/translational spring stiffness kx (kN/m or tf/m) */
  springKx?: number;
  /** Vertical axial/translational spring stiffness ky (kN/m or tf/m) */
  springKy?: number;
  /** Rotational/flexural spring stiffness k_theta (kN*m/rad or tf*m/rad) */
  springKtheta?: number;
}

export interface FrameMember {
  id: string;
  startNodeId: string;
  endNodeId: string;
  /** Relative flexural rigidity multiplier I / I_0 */
  iRel: number;
  /** Relative axial stiffness multiplier A / A_0 */
  aRel: number;
  /** Legacy boolean flag for internal bending moment hinge at start end */
  hingeStart?: boolean;
  /** Legacy boolean flag for internal bending moment hinge at end end */
  hingeEnd?: boolean;
  /** Member-end internal release at start end (overrides hingeStart when provided) */
  releaseStart?: MemberEndRelease;
  /** Member-end internal release at end end (overrides hingeEnd when provided) */
  releaseEnd?: MemberEndRelease;
  /** Semi-rigid rotational spring stiffness k_theta at start end when releaseStart === 'semi_rigid' */
  semiRigidKthetaStart?: number;
  /** Semi-rigid rotational spring stiffness k_theta at end end when releaseEnd === 'semi_rigid' */
  semiRigidKthetaEnd?: number;
  /** Whether the member is flexurally rigid (EI = infinity, 剛性桿) */
  isRigid?: boolean;
  /** Whether the member is an axial-force / truss bar (軸力桿，雙端鉸接且必考慮軸向變形 EA) */
  isAxial?: boolean;
  /** Whether the member is tension-only (只受拉桿件，如拉索／拉桿斜撐；受壓時自動鬆弛退出工作 N = 0) */
  tensionOnly?: boolean;
}

export interface NodalLoad {
  id: string;
  nodeId: string;
  /** Global +X force (right positive) */
  fx: number;
  /** Global +Y force (up positive) */
  fy: number;
  /** Global Z external moment (CW positive) */
  mz: number;
  /** Optional algebraic expression for fx (e.g. "P", "-2P", "0.5P + 10") */
  fxExpr?: string;
  /** Optional algebraic expression for fy (e.g. "-P", "-2P") */
  fyExpr?: string;
  /** Optional algebraic expression for mz (e.g. "M", "2M") */
  mzExpr?: string;
}

export interface MemberLoad {
  id: string;
  memberId: string;
  type: MemberLoadType;
  /**
   * global_y: positive value means DOWNWARD (-Y), intensity per unit member length L
   * global_y_proj: positive value means DOWNWARD (-Y), intensity per unit HORIZONTAL projection L_x = L|cos|
   * global_x: positive value means RIGHTWARD (+X), intensity per unit member length L
   * global_x_proj: positive value means RIGHTWARD (+X), intensity per unit VERTICAL projection L_y = L|sin|
   * local_perp: positive value means along local -y (downward for horizontal L->R beam, rightward for bottom->top column)
   */
  direction: LoadDirection;
  /** Intensity w (udl, uniform_moment CW+ per m) or magnitude P (point) or moment M (moment, CW positive) */
  w: number;
  /** Distance from start node along member (position for point/moment loads, or start distance for udl, default 0) */
  a?: number;
  /** End distance from start node along member (for partial-span udl, default L) */
  b?: number;
  /** End intensity w2 (for linear/trapezoidal load; start intensity is w) */
  w2?: number;
  /** Optional algebraic expression for w (e.g. "w", "2w", "P", "1.5P") */
  wExpr?: string;
  /** Optional algebraic expression for w2 (e.g. "2w", "w") */
  w2Expr?: string;
}

export interface DisplacementQuery {
  nodeId: string;
  dof: QueryDof;
}

export interface FrameModel {
  title: string;
  description?: string;
  unitSystem: UnitSystem;
  /** Reference flexural rigidity EI_0 (kN*m^2 or tf*m^2) */
  baseEI: number;
  /** Reference axial rigidity EA_0 (kN or tf) when axial deformation is considered */
  baseEA: number;
  /** Standard textbook exam assumption: ignore axial deformation (EA -> infinity) */
  ignoreAxialDeformation: boolean;
  nodes: FrameNode[];
  members: FrameMember[];
  nodalLoads: NodalLoad[];
  memberLoads: MemberLoad[];
  displacementQuery: DisplacementQuery;
  /** Optional preview numeric values for symbolic load variables (default: 1 for each symbol) */
  symbolicValues?: Record<string, number>;
  /** Optional user-selected redundant keys (`${kind}:${targetId}`) for Force / Least Work Method */
  customRedundantIds?: string[];
}

/** Polynomial c[0] + c[1]*x + c[2]*x^2 + c[3]*x^3 over local x in [x0, x1] */
export interface PolySegment {
  x0: number;
  x1: number;
  /** Coefficients of x (NOT x - x0), so M(x) = sum c[k] * x^k */
  coeffs: number[];
}

export interface MemberSamplePoint {
  x: number;
  N: number;
  V: number;
  M: number;
  /** Deflected local transverse displacement v(x) (m) */
  v: number;
  /** Deflected local axial displacement u(x) (m) */
  u: number;
  /** Exact section rotation theta(x) = dv/dx (CCW+, rad) */
  theta: number;
  /** Global horizontal displacement ux(x) (m, right+) */
  ux: number;
  /** Global vertical displacement uy(x) (m, up+) */
  uy: number;
  /** Global undeformed coordinates */
  gx: number;
  gy: number;
}

export interface MemberResult {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  angleRad: number;
  cos: number;
  sin: number;
  iRel: number;
  aRel: number;
  isRigid: boolean;
  isAxial: boolean;
  /** True when configured as a tension-only member (只受拉桿件) */
  tensionOnly: boolean;
  /** True when a tension-only member entered compression and deactivated (鬆弛退出工作, N = 0) */
  isSlack: boolean;
  EI: number;
  EA: number;
  hingeStart: boolean;
  hingeEnd: boolean;
  releaseStart: MemberEndRelease;
  releaseEnd: MemberEndRelease;
  /** Resolved semi-rigid rotational spring stiffness k_theta at start end (0 if not semi-rigid) */
  semiRigidKthetaStart?: number;
  /** Resolved semi-rigid rotational spring stiffness k_theta at end end (0 if not semi-rigid) */
  semiRigidKthetaEnd?: number;
  /** Fixed-end forces in local coordinates [Ni, Vi, Mi, Nj, Vj, Mj] (CCW+ moments) */
  femLocal: [number, number, number, number, number, number];
  /** Final member end forces in local coordinates [Ni, Vi, Mi, Nj, Vj, Mj] (CCW+ moments) */
  endForcesLocal: [number, number, number, number, number, number];
  /** Final member end forces in global coordinates [Fxi, Fyi, Mzi, Fxj, Fyj, Mzj] */
  endForcesGlobal: [number, number, number, number, number, number];
  /** Recovered actual local end displacements [u1, v1, th1, u2, v2, th2] (CCW+ rotations, m & rad) */
  endDisplacementsLocal: [number, number, number, number, number, number];
  /** Exact member start-end rotation (CCW+, rad) — reflects true rotation even at internal hinges */
  thetaStart: number;
  /** Exact member far-end rotation (CCW+, rad) — reflects true rotation even at internal hinges */
  thetaEnd: number;
  /** Local 6x6 stiffness matrix */
  kLocal: number[][];
  /** Global 6x6 stiffness matrix */
  kGlobal: number[][];
  /** Transformation matrix 6x6 */
  T: number[][];
  /** Exact piecewise polynomials */
  momentPoly: PolySegment[];
  shearPoly: PolySegment[];
  axialPoly: PolySegment[];
  /** Exact piecewise polynomials for elastic curve: rotation theta(x), local transverse v(x), local axial u(x) */
  slopePoly: PolySegment[];
  deflectionPoly: PolySegment[];
  axialDispPoly: PolySegment[];
  /** Dense sampling points for SVG diagrams */
  samples: MemberSamplePoint[];
  maxPosM: { x: number; value: number };
  maxNegM: { x: number; value: number };
  maxAbsV: { x: number; value: number };
  maxAbsN: { x: number; value: number };
  /** Maximum local transverse deflection v(x) along the member */
  maxAbsDeflection: { x: number; v: number; ux: number; uy: number; total: number };
  /** Maximum global displacement magnitude sqrt(ux^2 + uy^2) along the member */
  maxGlobalDisp: { x: number; ux: number; uy: number; total: number };
  /** Maximum absolute section rotation |theta(x)| along the member */
  maxAbsTheta: { x: number; value: number };
}

export interface NodeResult {
  nodeId: string;
  x: number;
  y: number;
  support: SupportType;
  internalJoint: NodeInternalJoint;
  /** Resolved rotational spring stiffness for semi-rigid internal joint (0 if not semi-rigid) */
  internalJointKtheta?: number;
  /** Active horizontal spring stiffness kx (0 if none or rigidly restrained) */
  springKx: number;
  /** Active vertical spring stiffness ky (0 if none or rigidly restrained) */
  springKy: number;
  /** Active rotational spring stiffness k_theta (0 if none or rigidly restrained) */
  springKtheta: number;
  /** Global displacements [ux (m), uy (m), theta (rad)] */
  ux: number;
  uy: number;
  theta: number;
  /** Global support & spring reactions [Rx, Ry, Mz] (0 for unrestrained DOFs without springs) */
  rx: number;
  ry: number;
  mz: number;
}

export interface StaticCheckSummary {
  sumFx: number;
  sumFy: number;
  sumMz: number;
  reactionCount: number;
  memberCount: number;
  nodeCount: number;
  internalHingeEquations: number;
  /** General 2D planar static indeterminacy r_total = R + 3m - 3j - c */
  totalStaticIndeterminacy: number;
  /** Purely axial redundant constraints r_axial = (m + R_trans) - rank(C_axial) */
  axialIndeterminacy: number;
  /** Flexural static indeterminacy ignoring axial deformation r_flex = r_total - r_axial */
  flexuralIndeterminacy: number;
  /** Active static indeterminacy (r_flex when ignoring axial deformation, else r_total) */
  staticIndeterminacy: number;
  /** Free rotational DOFs (excluding fixed supports and pure internal-hinge dummy rotations) */
  freeRotationCount: number;
  /** Kinematic indeterminacy ignoring axial deformation = freeRotationCount + swayModeCount */
  kinematicIndeterminacyInext: number;
  /** Free DOFs in full DSM (including axial deformation DOFs) */
  freeDofCount: number;
  /** Number of independent sway modes (ignoring axial deformation) */
  swayModeCount: number;
}

export interface MemberFemLoadStep {
  loadId: string;
  /** Human-readable load description */
  label: string;
  /** Optional inclined/projected transverse load projection formula + numerical substitution */
  projectionLatex?: string;
  /** Step-by-step formula + numerical substitution for raw fixed-fixed FEM^0_ij (CW+) */
  rawIJLatex: string;
  /** Step-by-step formula + numerical substitution for raw fixed-fixed FEM^0_ji (CW+) */
  rawJILatex: string;
  /** Step-by-step formula + numerical substitution for raw fixed-end shears V^0_i, V^0_j (local +y) */
  rawShearLatex?: string;
  rawIJ: number;
  rawJI: number;
  rawVi: number;
  rawVj: number;
  rawNi: number;
  rawNj: number;
}

export interface MemberFemStepDetail {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  cos: number;
  sin: number;
  isInclined: boolean;
  isAxial?: boolean;
  isRigid?: boolean;
  hasLoads: boolean;
  /** End boundary condition summary for FEM derivation */
  boundaryLabel: string;
  loadSteps: MemberFemLoadStep[];
  /** Unmodified fixed-fixed raw sums (CW+ for moments, local +y for shears, local +x for axial) */
  rawSumIJ: number;
  rawSumJI: number;
  rawSumVi: number;
  rawSumVj: number;
  rawSumNi: number;
  rawSumNj: number;
  /** Populated when loadSteps.length > 1: explicit superposition sum for raw FEM^0 */
  rawSumIJLatex?: string;
  rawSumJILatex?: string;
  rawSumShearLatex?: string;
  /** True when end-hinge, pin-support condensation, or shear-slide release modifies raw FEM^0 -> FEM^* */
  releaseModified: boolean;
  releaseReason?: string;
  modIJLatex?: string;
  modJILatex?: string;
  modShearLatex?: string;
  /** Final fixed-end moments (CW+) and local fixed-end shears/axials after release modification */
  finalFemIJ: number;
  finalFemJI: number;
  finalVi: number;
  finalVj: number;
  finalNi: number;
  finalNj: number;
}

export interface MatrixStiffnessDerivation {
  dofLabels: string[];
  freeDofIndices: number[];
  restrainedDofIndices: number[];
  freeDofLabels: string[];
  restrainedDofLabels: string[];
  /** Reduced stiffness matrix K_ff */
  Kff: number[][];
  /** Equivalent nodal load vector P_f (applied nodal - assembled FEM) */
  Pf: number[];
  /** Solved free displacements D_f */
  Df: number[];
  /** Global equivalent nodal loads from member loads */
  memberEquivGlobal: number[];
  /** Applied direct nodal loads */
  directNodalGlobal: number[];
  /** Assembled full K (for small frames) */
  KfullSize: number;
  /** Detailed step-by-step FEM calculation per member */
  femDetails: MemberFemStepDetail[];
  memberSummaries: Array<{
    memberId: string;
    startNodeId: string;
    endNodeId: string;
    length: number;
    angleDeg: number;
    cos: number;
    sin: number;
    isRigid?: boolean;
    isAxial?: boolean;
    tensionOnly?: boolean;
    isSlack?: boolean;
    aRel?: number;
    dofMap: string[];
    kLocal: number[][];
    kGlobal: number[][];
    femLocal: number[];
    endForcesLocal: number[];
  }>;
}

export interface DirectStiffnessDofSpec {
  index: number;
  kind: 'rotation' | 'sway';
  symbol: string;
  description: string;
  unitLabel: string;
  nodeId?: string;
  swayModeIndex?: number;
  /** Applied direct external load P_0 along this DOF */
  p0: number;
  /** Locked-structure fixed-end restraining force P_F along this DOF */
  pF: number;
  /** Equivalent nodal force P = P_0 - P_F */
  pEq: number;
  pFormulaNote: string;
  /** Explicit LaTeX equation showing assembly of P_F from FEM^* or V^* */
  pFLatex?: string;
  /** Explicit LaTeX equation showing P = P_0 - P_F */
  pEqLatex?: string;
}

export interface DirectStiffnessUnitMemberEffect {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
  isRigid?: boolean;
  isAxial?: boolean;
  /** CW+ end moment / EI_0 at start end due to D_j = 1 */
  mijEI: number;
  /** CW+ end moment / EI_0 at end end due to D_j = 1 */
  mjiEI: number;
  formulaNote: string;
}

export interface DirectStiffnessUnitCase {
  dofIndex: number;
  symbol: string;
  description: string;
  kind: 'rotation' | 'sway';
  /** Active member end-moment contributions (divided by EI_0) under D_j = 1 */
  memberEffects: DirectStiffnessUnitMemberEffect[];
  /** Active spring stiffness contributions (divided by EI_0) under D_j = 1 */
  springNotes: string[];
  /** Column j of normalized stiffness matrix S_bar = S / EI_0 */
  columnBar: number[];
  /** Equilibrium assembly explanation for each non-zero entry S_{ij} */
  columnExplanations: Array<{
    rowIndex: number;
    rowSymbol: string;
    valueBar: number;
    exprLatex: string;
  }>;
  /** Nodal deformation pattern for rendering the unit displacement SVG diagram */
  nodalPattern: Record<string, { ux: number; uy: number; thetaCW: number }>;
  /** For sway DOFs: primary controlling node and translation direction ('ux' preferred for frames) */
  primaryNodeId?: string;
  primaryDir?: 'ux' | 'uy';
}

export interface DirectStiffnessCondensedNode {
  nodeId: string;
  kind: 'internal_hinge' | 'pin_support' | 'roller_support' | 'member_hinge';
  reason: string;
  modifiedMemberId?: string;
}

export interface DirectStiffnessModifiedMember {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  /** Effective hinged/released ends used in Direct Stiffness stiffness & FEM assembly */
  effHingeStart: boolean;
  effHingeEnd: boolean;
  /** Whether this member was modified specifically by zero-moment condensation (not already hinged in FEM) */
  newlyCondensedStart: boolean;
  newlyCondensedEnd: boolean;
  reason: string;
  stiffnessNote: string;
  femNote: string;
}

export interface DirectStiffnessDerivation {
  applicable: boolean;
  warning?: string;
  dofs: DirectStiffnessDofSpec[];
  condensedNodes: DirectStiffnessCondensedNode[];
  modifiedMembers: DirectStiffnessModifiedMember[];
  /** Detailed step-by-step FEM^0 -> FEM^* and V^* calculation per member */
  femDetails: MemberFemStepDetail[];
  swayModes: SwayModeInfo[];
  /** Factorized symmetric stiffness matrix S_bar such that S = EI_0 * S_bar */
  Sbar: number[][];
  /** Direct nodal load vector {P_0} */
  P0: number[];
  /** Locked-structure restraining force vector {P_F} */
  PF: number[];
  /** Equivalent nodal force vector {P} = {P_0} - {P_F} */
  P: number[];
  /** Solved EI_0 * {D} (CW+ for rotations, sway mode amplitude for sway) */
  DEI: number[];
  /** Solved actual {D} (rad CW+ or m) */
  DActual: number[];
  /** Per-DOF unit displacement derivation cases (for building each column of [S]) */
  unitCases: DirectStiffnessUnitCase[];
  /** Member end-moment superposition breakdown: M = FEM + sum m^(j) * D_j */
  memberSuperposition: Array<{
    memberId: string;
    startNodeId: string;
    endNodeId: string;
    isRigid?: boolean;
    isAxial?: boolean;
    femIJ: number;
    femJI: number;
    /** Unit-displacement moment coefficients (per EI_0*D_j) for each DOF j */
    unitCoeffIJ: number[];
    unitCoeffJI: number[];
    /** Numerical contributions m^(j) * D_j for each DOF j */
    contribIJ: number[];
    contribJI: number[];
    finalMIJ: number;
    finalMJI: number;
  }>;
  endMoments: Record<string, { mij: number; mji: number }>;
  /** Reconstructed nodal displacements & rotations (ux right+, uy up+, theta CCW+) */
  nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }>;
}

export interface SwayModeInfo {
  index: number;
  symbol: string;
  description: string;
  /** Nodal translational displacement pattern for unit sway [ux0, uy0, ux1, uy1, ...] */
  nodalPattern: Record<string, { ux: number; uy: number }>;
  /** Chord rotation psi_m = (v_j - v_i) / L for unit sway on each member */
  memberChordRotations: Record<string, number>;
  /** Primary controlling node and direction for this sway DOF ('ux' prioritized over 'uy') */
  primaryNodeId?: string;
  primaryDir?: 'ux' | 'uy';
}

export interface SlopeDeflectionMemberEq {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
  aRel?: number;
  isRigid?: boolean;
  isAxial?: boolean;
  hingeMode: 'both_fixed' | 'start_hinged' | 'end_hinged' | 'both_hinged' | 'shear_released';
  /** True when an exterior pin/roller/zero-moment end was statically condensed to use the 3EI/L modified equation */
  isModifiedPinEquation?: boolean;
  condensedEndNodeId?: string;
  femIJ: number;
  femJI: number;
  femFormulaNote: string;
  eqIJLatex: string;
  eqJILatex: string;
  finalMIJ: number;
  finalMJI: number;
}

export interface SlopeDeflectionCondensedNode {
  nodeId: string;
  reason: string;
  modifiedMemberId?: string;
}

export interface SlopeDeflectionDerivation {
  applicable: boolean;
  warning?: string;
  unknownSymbols: string[];
  unknownDescriptions: string[];
  unknownValuesEI: number[];
  unknownValuesActual: number[];
  /** Zero-moment pin/roller/hinged nodes excluded from rotational DOFs (handled via modified 3EI/L equations) */
  condensedNodes?: SlopeDeflectionCondensedNode[];
  swayModes: SwayModeInfo[];
  /** Detailed step-by-step FEM calculation per member */
  femDetails: MemberFemStepDetail[];
  memberEquations: SlopeDeflectionMemberEq[];
  equilibriumEquations: Array<{
    title: string;
    latex: string;
    expandedLatex: string;
  }>;
  matrixA: number[][];
  vectorB: number[];
  endMoments: Record<string, { mij: number; mji: number }>;
  /** Reconstructed nodal displacements & rotations (ux right+, uy up+, theta CCW+) */
  nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }>;
}

export interface SyntheticMdColumn {
  key: string;
  nodeId: string;
  memberId: string;
  farNodeId: string;
  df: number;
  cof: number;
  kRel: number;
  isRigid?: boolean;
  isAxial?: boolean;
  isPinModified: boolean;
  isSpring?: boolean;
}

export interface SyntheticMdSwayFemMemberStep {
  memberId: string;
  memberLabel: string;
  endConditionNote: string;
  chordRotationLatex: string;
  rawFemLatex: string;
  ratioLatex: string;
}

export interface SyntheticMdSwayModeParam {
  modeIndex: number;
  symbol: string;
  swaySymbol: string;
  description: string;
  scaleEI: number;
  relationLatex: string;
  scaleReasonLatex?: string;
  memberSteps: SyntheticMdSwayFemMemberStep[];
  swayFemLatex: Array<{ key: string; expr: string; phi: number }>;
  solvedS: number;
  solvedDelta: number;
}

export interface SyntheticMdJointUnknown {
  nodeId: string;
  symbol: string;
  sumKRel: number;
  initialUnbalanced: number;
  externalMomentCW: number;
  /** Explicit step-by-step LaTeX formula for U_i^0 = sum FEM_ij^0 - M_{i,ext} */
  unbalancedLatex: string;
  solvedD: number;
  solvedThetaCW: number;
}

export interface SyntheticMdEquation {
  kind: 'joint' | 'sway';
  title: string;
  symbolicLatex: string;
  expandedLatex: string;
}

export interface SyntheticMdTableRow {
  label: string;
  type:
    | 'df'
    | 'cof'
    | 'fem'
    | 'sway_expr'
    | 'sway_val'
    | 'dist'
    | 'co'
    | 'total'
    | 'sym_dist'
    | 'sym_co'
    | 'sym_total';
  values?: Record<string, number>;
  textValues?: Record<string, string>;
  /** Optional circled arrow badge per end key (e.g. "①", "④", "⑤") linking table cells to derivation steps */
  cellBadges?: Record<string, string>;
}

export interface SyntheticMdPropagationStep {
  /** Circled arrow number (1 -> ①, 2 -> ②, ...) */
  arrowIndex: number;
  arrowBadge: string;
  /** Semantic category matching textbook workflow */
  kind:
    | 'seed_assign_and_co'
    | 'origin_sum_known'
    | 'origin_balance_deduce'
    | 'origin_backcalc_co'
    | 'arrival_infer_dm'
    | 'arrival_ratio_dm'
    | 'arrival_co_far'
    | 'arrival_sum_total';
  jointId: string;
  targetJointId?: string;
  title: string;
  description: string;
  formulasLatex: string[];
}

export interface SyntheticMdSeedVar {
  index: number;
  symbol: string;
  plainSymbol: string;
  originJointId: string;
  scaleFactor: number;
  solvedValue: number;
  assignmentSummaryLatex: string;
}

export interface SyntheticMdDisplacementStep {
  category: 'free_joint_rotation' | 'sway_displacement' | 'pin_end_rotation' | 'nodal_translation';
  title: string;
  description?: string;
  formulasLatex: string[];
}

export interface MomentDistributionDerivation {
  applicable: boolean;
  warning?: string;
  hasSway: boolean;
  /** Detailed step-by-step FEM^0 calculation (including pin-leaf release) per member */
  femDetails: MemberFemStepDetail[];
  jointStiffnessTable: Array<{
    nodeId: string;
    support: SupportType;
    sumKRel: number;
    hasRigidMember?: boolean;
    members: Array<{
      memberId: string;
      farNodeId: string;
      length: number;
      iRel: number;
      isRigid?: boolean;
      isAxial?: boolean;
      stiffnessFactor: number;
      stiffnessFormula: string;
      df: number;
      cof: number;
      isPinModified: boolean;
      isSpring?: boolean;
    }>;
  }>;
  /** Seed unknown variable(s) (x, y, ...) assumed at starting joint(s) ("出發點") */
  seedVars: SyntheticMdSeedVar[];
  /** Ordered starting joint(s) ("出發點") and arrival joint(s) ("到達點") */
  originJointIds: string[];
  arrivalJointIds: string[];
  /** Numbered step-by-step propagation arrows (①→②→③→④→⑤→⑥→⑦→⑧) filling the symbolic table BEFORE solving */
  propagationSteps: SyntheticMdPropagationStep[];
  /** Symbolic 綜合彎矩分配表 filled with algebraic expressions in x (and S) BEFORE solving equations */
  symbolicTableRows: SyntheticMdTableRow[];
  jointUnknowns: SyntheticMdJointUnknown[];
  swayParams: SyntheticMdSwayModeParam[];
  twoJointLoopNote?: {
    jointA: string;
    jointB: string;
    ratio: number;
    formulaLatex: string;
  };
  /** Final equilibrium equations at arrival joint(s) (and sway shear equilibrium) solved AFTER filling the symbolic table */
  equations: SyntheticMdEquation[];
  columns: SyntheticMdColumn[];
  /** Numerical final 綜合彎矩分配總表 obtained by substituting solved x (and S) back into the symbolic table */
  tableRows: SyntheticMdTableRow[];
  jointBalanceChecks: Array<{
    nodeId: string;
    sumMoment: number;
    externalMomentCW: number;
    residual: number;
  }>;
  /** Step-by-step derivation formulas for back-calculating rotations, sway displacements, and pin-end rotations */
  displacementSteps: SyntheticMdDisplacementStep[];
  endMoments: Record<string, { mij: number; mji: number }>;
  /** Reconstructed nodal displacements & rotations (ux right+, uy up+, theta CCW+) */
  nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }>;
}

export interface RedundantSpec {
  /** Stable canonical key: `${kind}:${targetId}` */
  id: string;
  index: number;
  symbol: string;
  label: string;
  description: string;
  kind:
    | 'support_rx'
    | 'support_ry'
    | 'support_mz'
    | 'spring_kx'
    | 'spring_ky'
    | 'spring_ktheta'
    | 'member_hinge_start'
    | 'member_hinge_end'
    | 'member_axial';
  targetId: string;
  unit: string;
  solvedValue: number;
  /** Elastic spring stiffness k if this redundant is a released spring or released axial bar (EA/L) */
  springStiffness?: number;
}

export interface RedundantCandidateInfo {
  /** Stable canonical key: `${kind}:${targetId}` */
  id: string;
  kind: RedundantSpec['kind'];
  targetId: string;
  /** LaTeX label, e.g. M_A, H_C, V_B, M_{AB}, N_{AD} */
  label: string;
  /** Short human-readable description for selector UI */
  shortLabel: string;
  description: string;
  category: 'support' | 'spring' | 'internal';
  unit: string;
  springStiffness?: number;
}

export interface MemberIntegralDetail {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
  aRel?: number;
  isRigid?: boolean;
  isAxial?: boolean;
  mAPolyLatex: string;
  mBPolyLatex: string;
  integralEI: number;
  integralActual: number;
  segmentDetails: Array<{
    x0: number;
    x1: number;
    mALatex: string;
    mBLatex: string;
    valueEI: number;
  }>;
}

export interface ForceEnergyMemberFunctions {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
  aRel?: number;
  isRigid?: boolean;
  isAxial?: boolean;
  m0Poly: PolySegment[];
  m0Latex: string;
  miPolys: PolySegment[][];
  miLatex: string[];
  finalMPoly: PolySegment[];
  finalMLatex: string;
  symbolicTotalMLatex: string;
  mQueryPoly: PolySegment[];
  mQueryLatex: string;
}

export interface ForceEnergyDerivation {
  applicable: boolean;
  warning?: string;
  isStaticallyDeterminate: boolean;
  indeterminacy: number;
  axialRedundantNotes: string[];
  redundants: RedundantSpec[];
  /** All candidate releases available for user-selected redundants */
  availableRedundants: RedundantCandidateInfo[];
  /** Whether the current solution uses user-selected redundants instead of auto-selection */
  isCustomRedundants?: boolean;
  primaryStructureNote: string;
  memberFunctions: ForceEnergyMemberFunctions[];
  /** Flexibility matrix delta_ij * EI_0 */
  deltaMatrixEI: number[][];
  /** Primary displacement vector Delta_i0 * EI_0 */
  delta0VectorEI: number[];
  /** Detailed member-by-member breakdown of Delta_i0 */
  delta0Details: MemberIntegralDetail[][];
  /** Detailed member-by-member breakdown of delta_ij */
  deltaIJDetails: MemberIntegralDetail[][][];
  /** Solved redundant values X_i */
  solvedX: number[];
  /** Total bending strain energy U * EI_0 and actual U */
  strainEnergyEI: number;
  strainEnergyActual: number;
  /** Displacement query via Unit Load / Castigliano's 2nd Theorem */
  query: {
    nodeId: string;
    dof: QueryDof;
    dofLabel: string;
    unitLoadLabel: string;
    resultUnit: string;
    valueEI: number;
    valueActual: number;
    dsmCheckActual: number;
    memberDetails: MemberIntegralDetail[];
  };
  endMoments: Record<string, { mij: number; mji: number }>;
  /** Support reactions on the statically determinate primary structure under external loads (M0 state) */
  primarySupportReactions?: Record<string, { rx: number; ry: number; mz: number }>;
  /** Unit support reactions on the primary structure under each unit redundant X_k = 1 */
  unitSupportReactions?: Array<Record<string, { rx: number; ry: number; mz: number }>>;
  /** Member end moments (CW+ convention) on the primary structure under external loads (M0 state) */
  primaryMemberEndMoments?: Record<string, { mij: number; mji: number }>;
  /** Unit member end moments (CW+ convention) on the primary structure under each unit redundant X_k = 1 */
  unitMemberEndMoments?: Array<Record<string, { mij: number; mji: number }>>;
  /** Member axial force polynomials N_0(x) (tension+) on the primary structure under external loads */
  primaryAxialPolys?: Record<string, PolySegment[]>;
  /** Unit member axial force polynomials n_k(x) (tension+) on the primary structure under X_k = 1 */
  unitAxialPolys?: Array<Record<string, PolySegment[]>>;
}

export type SymmetryLoadKind =
  | 'pure_symmetric'
  | 'pure_antisymmetric'
  | 'general_decomposed'
  | 'asymmetric_structure';

export interface SymmetryHalfSolution {
  kind: 'symmetric' | 'antisymmetric';
  title: string;
  axisBoundaryNote: string;
  /** Half-structure model used for displacement methods (with slide_shear on symmetric cut beams to minimize DOFs) */
  dispModel: FrameModel;
  /** Half-structure model used for force/energy methods (with guided_y on symmetric cut beams) */
  forceModel: FrameModel;
  /** Full analysis result of the reduced half-structure (combined disp + force solvers) */
  analysis: FrameAnalysisResult;
  /** Active displacement DOF count (Direct Stiffness Method) */
  dispDofCount: number;
  /** Active force-method static indeterminacy */
  forceIndeterminacy: number;
  /** Whether <= 3 exam limit is satisfied */
  dispExamFeasible: boolean;
  forceExamFeasible: boolean;
  /** Cut midpoint nodes created on the symmetry axis (for diagram rendering) */
  cutNodeIds: string[];
  /** On-axis members kept with half stiffness (I/2) */
  halfStiffnessMemberIds: string[];
  /** On-axis center columns omitted from symmetric half-structure (M = 0, pure axial) */
  omittedCenterColumnIds: string[];
}

export interface SymmetrySuperpositionRow {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  category: 'left' | 'right_mirror' | 'crossing' | 'center_column';
  /** Formula note explaining how full M is reconstructed from M_sym and M_anti */
  ruleNote: string;
  symIJ: number;
  antiIJ: number;
  fullIJ: number;
  symJI: number;
  antiJI: number;
  fullJI: number;
}

export interface FrameSymmetryAnalysis {
  isSymmetric: boolean;
  axisX?: number;
  loadKind: SymmetryLoadKind;
  summaryText: string;
  /** Original full-structure complexity */
  fullDispDofCount: number;
  fullForceIndeterminacy: number;
  /** Reduced exam complexity (max across required half-structures) */
  reducedMaxDispDof: number;
  reducedMaxForceIndeterminacy: number;
  /** Exam recommendation summary */
  examRecommendation: string;
  /** Load decomposition explanation bullets */
  decompositionNotes: string[];
  /** Symmetric half-structure solution (present if symmetric load component is non-zero) */
  symmetricHalf?: SymmetryHalfSolution;
  /** Anti-symmetric half-structure solution (present if anti-symmetric load component is non-zero) */
  antisymmetricHalf?: SymmetryHalfSolution;
  /** Superposition table reconstructing full member end moments from half-structures */
  superpositionRows: SymmetrySuperpositionRow[];
  /** Maximum moment discrepancy vs full FEM solution (for numerical verification) */
  maxSuperpositionError: number;
}

export interface SymbolicLinearExpr {
  /** Constant numeric term (from non-symbolic loads, if any) */
  constant: number;
  /** Map of symbol name -> exact numerical coefficient */
  coeffs: Record<string, number>;
  /** Human-readable algebraic formula (e.g. "3/8 P + 2 w") */
  text: string;
  /** KaTeX/LaTeX algebraic formula (e.g. "\\frac{3}{8}P + 2w") */
  latex: string;
  /** Preview numeric value evaluated at model.symbolicValues */
  numeric: number;
}

export interface SymbolicNodeResult {
  nodeId: string;
  support: SupportType;
  rx: SymbolicLinearExpr;
  ry: SymbolicLinearExpr;
  mz: SymbolicLinearExpr;
  /** Displacement scaled by EI_0: actual ux = uxEI / EI_0 */
  uxEI: SymbolicLinearExpr;
  /** Displacement scaled by EI_0: actual uy = uyEI / EI_0 */
  uyEI: SymbolicLinearExpr;
  /** Rotation scaled by EI_0: actual theta = thetaEI / EI_0 */
  thetaEI: SymbolicLinearExpr;
}

export interface SymbolicMemberResult {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  isAxial: boolean;
  isRigid: boolean;
  mStart: SymbolicLinearExpr;
  mEnd: SymbolicLinearExpr;
  vStart: SymbolicLinearExpr;
  vEnd: SymbolicLinearExpr;
  nStart: SymbolicLinearExpr;
  nEnd: SymbolicLinearExpr;
}

export interface SymbolicBasisSummary {
  symbol: string;
  previewValue: number;
  /** Full FEM result for unit load (symbol = 1, all other loads = 0) */
  nodes: NodeResult[];
  members: MemberResult[];
}

export interface SymbolicAnalysisResult {
  active: boolean;
  /** Ordered unique symbolic variables detected across loads (e.g. ['P', 'w']) */
  symbols: string[];
  /** Whether any constant numeric load is present alongside symbolic loads */
  hasConstantPart: boolean;
  /** Preview numeric values used for diagrams and 8-method derivations */
  previewValues: Record<string, number>;
  /** Per-node symbolic reactions and EI_0-scaled displacements */
  nodes: SymbolicNodeResult[];
  /** Per-member symbolic end forces (M, V, N) */
  members: SymbolicMemberResult[];
  /** Symbolic expression for the requested displacement query (scaled by EI_0) */
  queryDispEI?: {
    nodeId: string;
    dof: QueryDof;
    expr: SymbolicLinearExpr;
  };
  /** Unit-load basis results for per-symbol diagram preview */
  basisCases: SymbolicBasisSummary[];
  /** Maximum discrepancy between symbolic superposition at previewValues and direct FEM */
  maxSuperpositionError: number;
}

export interface TrussZeroForceInfo {
  memberId: string;
  jointId: string;
  rule: 'two_bar_unloaded' | 'three_bar_collinear';
  reason: string;
}

export interface TrussJointBarEntry {
  memberId: string;
  otherNodeId: string;
  /** Direction cosine from this joint toward otherNodeId */
  ux: number;
  uy: number;
  known: boolean;
  /** Axial force (+ tension, - compression) */
  force: number;
}

export interface TrussJointStep {
  step: number;
  nodeId: string;
  externalFx: number;
  externalFy: number;
  reactionFx: number;
  reactionFy: number;
  bars: TrussJointBarEntry[];
  eqFxLatex: string;
  eqFyLatex: string;
  /** Uncollapsed term-by-term substitution for sum Fx = 0 */
  expandedFxLatex?: string;
  /** Uncollapsed term-by-term substitution for sum Fy = 0 */
  expandedFyLatex?: string;
  /** Explicit step-by-step algebraic solution lines (substitution or Cramer's rule) */
  solveStepsLatex?: string[];
  solved: Array<{
    memberId: string;
    force: number;
    state: 'T' | 'C' | '0';
  }>;
}

export interface TrussSectionEquation {
  targetMemberId: string;
  equationType: 'moment' | 'fy' | 'fx';
  momentCenterLabel?: string;
  momentCenterX?: number;
  momentCenterY?: number;
  description: string;
  eqLatex: string;
  /** Uncollapsed term-by-term external force/reaction x lever arm substitution */
  expandedEqLatex?: string;
  solvedForce: number;
  state: 'T' | 'C' | '0';
}

export interface TrussSectionCut {
  cutIndex: number;
  label: string;
  xCut: number;
  /** Optional polyline cut path in world coordinates for slanted or curved cuts */
  cutPath?: Array<{ x: number; y: number }>;
  fbdSide: 'left' | 'right';
  fbdNodeIds: string[];
  cutMemberIds: string[];
  equations: TrussSectionEquation[];
}

export interface TrussFundamentalLoop {
  loopIndex: number;
  label: string;
  /** Ordered closed cycle of node IDs (first === last) */
  nodeIds: string[];
  /** Ordered member IDs traversing the loop */
  memberIds: string[];
  /** Closing (chord) member ID outside the spanning tree */
  closingMemberId: string;
  /** Vector closure residual |sum(u_end - u_start)| around the loop */
  closureResidualX: number;
  closureResidualY: number;
  /** Member elongations around the loop */
  bars: Array<{
    memberId: string;
    startNodeId: string;
    endNodeId: string;
    length: number;
    EA: number;
    force: number;
    elongation: number;
  }>;
}

export interface TrussLoopRedundantInfo {
  index: number;
  symbol: string;
  kind: 'internal_bar' | 'support_rx' | 'support_ry';
  targetId: string;
  description: string;
  /** Member IDs participating in this self-equilibrating loop (non-zero unit force n_e) */
  loopMemberIds: string[];
  /** Unit self-equilibrating forces n_{e,k} for all members (indexed by memberId) */
  unitForces: Record<string, number>;
  solvedValue: number;
}

export interface TrussDerivation {
  applicable: boolean;
  reason?: string;
  /** m + r - 2j */
  indeterminacy: number;
  memberCount: number;
  nodeCount: number;
  reactionCount: number;
  /** External support reactions summary */
  reactions: Array<{
    nodeId: string;
    support: SupportType;
    rx: number;
    ry: number;
  }>;
  /** Explicit global static equilibrium equations for computing support reactions */
  reactionEqsLatex?: string[];
  /** Automatically identified zero-force members */
  zeroForceMembers: TrussZeroForceInfo[];
  /** Method of Joints (節點法) */
  joints: {
    applicable: boolean;
    reason?: string;
    steps: TrussJointStep[];
    unsolvedMemberIds: string[];
    maxErrorVsFem: number;
  };
  /** Method of Sections (剖面法) */
  sections: {
    applicable: boolean;
    reason?: string;
    cuts: TrussSectionCut[];
    maxErrorVsFem: number;
  };
  /** Loop / Circuit Method (迴路法) */
  loop: {
    applicable: boolean;
    reason?: string;
    /** Number of independent fundamental cycles c = m - j + 1 */
    cycleCount: number;
    fundamentalLoops: TrussFundamentalLoop[];
    /** Self-equilibrating loop compatibility for indeterminate trusses (s > 0) */
    indeterminate?: {
      redundants: TrussLoopRedundantInfo[];
      /** Primary determinate truss forces N_0 */
      primaryForces: Record<string, number>;
      /** Loop flexibility matrix F (s x s) */
      flexMatrix: number[][];
      /** Primary loop gap vector delta_0 (length s) */
      delta0: number[];
      /** Solved redundant values X (length s) */
      solvedX: number[];
      /** Superposed final forces N_e */
      finalForces: Record<string, number>;
      maxErrorVsFem: number;
    };
  };
  /** Complete member axial force summary */
  memberSummary: Array<{
    memberId: string;
    startNodeId: string;
    endNodeId: string;
    length: number;
    EA: number;
    force: number;
    state: 'T' | 'C' | '0';
    elongation: number;
  }>;
}

export type TensionOnlyMemberIterStatus =
  | 'tension_active'
  | 'compression_triggered'
  | 'slack_inactive'
  | 'reactivated_triggered';

export interface TensionOnlyMemberIterSnapshot {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  eaOverL: number;
  axialForce: number;
  elongationM: number;
  status: TensionOnlyMemberIterStatus;
}

export interface TensionOnlyNodeDispSnapshot {
  nodeId: string;
  ux: number;
  uy: number;
  theta: number;
}

export interface TensionOnlyIterationStep {
  iteration: number;
  activeIds: string[];
  inactiveIds: string[];
  deactivatedIds: string[];
  reactivatedIds: string[];
  /** Axial force N (tension+) of each tension-only member at this iteration (0 when slack) */
  memberAxials: Record<string, number>;
  /** Detailed per-member axial force, elongation, EA/L, and status at iteration k */
  memberStates: TensionOnlyMemberIterSnapshot[];
  /** Effective static indeterminacy r^(k) at this iteration */
  staticIndeterminacy: number;
  /** Total static indeterminacy r_total^(k) at this iteration */
  totalStaticIndeterminacy: number;
  /** Active member count m_eff^(k) at this iteration */
  activeMemberCount: number;
  /** Sum of axial stiffness EA/L over active tension-only members */
  activeTensionAxialStiffnessSum: number;
  /** External virtual/elastic strain energy W^(k) = 0.5 * Pf^T * Df (penalty-free compliance metric) */
  externalWork: number;
  /** Active tension-only axial stiffness retention ratio vs. Iteration 1 (0..1) */
  tensionStiffnessRetentionRatio: number;
  /** Global equivalent structural stiffness retention ratio W^(1) / W^(k) (0..1) */
  globalStiffnessRetentionRatio: number;
  /** Queried nodal displacement snapshot at this iteration */
  queryDisp: {
    nodeId: string;
    dof: QueryDof;
    value: number;
  };
  /** All nodal displacements at this iteration */
  nodeDisplacements: TensionOnlyNodeDispSnapshot[];
  /** Narrative engineering description of this iteration step */
  actionNote: string;
}

export interface TensionOnlyBarePrecheckMember {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  /** Endpoint distance change ΔL_0 (m) on the bare primary structure with all tension-only rods removed (+ = stretched, - = shortened) */
  bareDeltaLM: number;
  /** First-time predicted status from bare-structure deformation */
  predictedStatus: 'tension' | 'slack';
  /** Whether the first-time bare-structure prediction matches the final converged state */
  matchesFinal: boolean;
}

export interface TensionOnlyBarePrecheck {
  /** Whether the structure remains stable when all tension-only rods are temporarily removed */
  bareStructureStable: boolean;
  /** Explanation when removing all tension-only rods yields a mechanism */
  fallbackNote?: string;
  /** Per-member bare-structure endpoint distance change predictions */
  members: TensionOnlyBarePrecheckMember[];
  /** True if every tension-only rod's final state matched the first-time ΔL_0 prediction */
  allMatchedFirstTry: boolean;
}

export interface TensionOnlyAnalysisSummary {
  hasTensionOnlyMembers: boolean;
  converged: boolean;
  iterations: number;
  activeMemberIds: string[];
  slackMemberIds: string[];
  initialStaticIndeterminacy: number;
  effectiveStaticIndeterminacy: number;
  queryDispAmplificationRatio: number | null;
  querySecantStiffnessRetention: number | null;
  bareFramePrecheck?: TensionOnlyBarePrecheck;
  steps: TensionOnlyIterationStep[];
  warning?: string;
}

export interface FrameAnalysisResult {
  model: FrameModel;
  nodes: NodeResult[];
  members: MemberResult[];
  staticCheck: StaticCheckSummary;
  matrixDerivation: MatrixStiffnessDerivation;
  directStiffness: DirectStiffnessDerivation;
  slopeDeflection: SlopeDeflectionDerivation;
  momentDistribution: MomentDistributionDerivation;
  forceEnergy: ForceEnergyDerivation;
  truss: TrussDerivation;
  symmetry?: FrameSymmetryAnalysis;
  symbolic?: SymbolicAnalysisResult;
  tensionOnlySummary?: TensionOnlyAnalysisSummary;
}

export type RedundantPreference = 'external_first' | 'internal_first' | 'custom';

export interface TrussCastiglianoEffects {
  /** Thermal expansion coefficient alpha (1/°C), default 1.2e-5 (steel) */
  alpha: number;
  /** Prescribed support displacements per nodeId: dx/dy in mm (right+/up+), thetaMrad in mrad (CCW+, beams/frames) */
  supportDisplacementsMm: Record<string, { dx: number; dy: number; thetaMrad?: number }>;
  /** Fabrication length error per memberId in mm (too long +, too short -) */
  memberErrorsMm: Record<string, number>;
  /** Uniform average temperature change per memberId in °C (heating +, cooling -) */
  memberTempC: Record<string, number>;
  /** Section temperature gradient ΔT_g = T_bottom - T_top in °C (positive = bottom hotter -> positive curvature) */
  memberTempGradC?: Record<string, number>;
  /** Section depth h per memberId in m (default 0.5 m when ΔT_g is non-zero) */
  memberDepthM?: Record<string, number>;
}

export interface TrussCastiglianoConfig {
  preference: RedundantPreference;
  customIds: string[];
  effects: TrussCastiglianoEffects;
}

export const DEFAULT_TRUSS_CASTIGLIANO_CONFIG: TrussCastiglianoConfig = {
  preference: 'external_first',
  customIds: [],
  effects: {
    alpha: 1.2e-5,
    supportDisplacementsMm: {},
    memberErrorsMm: {},
    memberTempC: {},
    memberTempGradC: {},
    memberDepthM: {},
  },
};

export function cloneCastiglianoConfig(
  cfg?: Partial<TrussCastiglianoConfig> | null
): TrussCastiglianoConfig {
  const eff = cfg?.effects;
  const supportDisplacementsMm: Record<string, { dx: number; dy: number; thetaMrad?: number }> = {};
  if (eff?.supportDisplacementsMm) {
    for (const [k, v] of Object.entries(eff.supportDisplacementsMm)) {
      if (!v) continue;
      supportDisplacementsMm[k] = {
        dx: Number.isFinite(v.dx) ? v.dx : 0,
        dy: Number.isFinite(v.dy) ? v.dy : 0,
        ...(v.thetaMrad !== undefined && Number.isFinite(v.thetaMrad)
          ? { thetaMrad: v.thetaMrad }
          : {}),
      };
    }
  }
  return {
    preference: cfg?.preference ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG.preference,
    customIds: Array.isArray(cfg?.customIds) ? [...cfg.customIds] : [],
    effects: {
      alpha:
        eff && typeof eff.alpha === 'number' && Number.isFinite(eff.alpha)
          ? eff.alpha
          : DEFAULT_TRUSS_CASTIGLIANO_CONFIG.effects.alpha,
      supportDisplacementsMm,
      memberErrorsMm: eff?.memberErrorsMm ? { ...eff.memberErrorsMm } : {},
      memberTempC: eff?.memberTempC ? { ...eff.memberTempC } : {},
      memberTempGradC: eff?.memberTempGradC ? { ...eff.memberTempGradC } : {},
      memberDepthM: eff?.memberDepthM ? { ...eff.memberDepthM } : {},
    },
  };
}

export function getSavedRecordParamTags(
  model: FrameModel,
  cfg?: TrussCastiglianoConfig | null
): string[] {
  const tags: string[] = [];
  const hasFrameRedundants = Boolean(model.customRedundantIds && model.customRedundantIds.length > 0);
  const hasTrussRedundants = Boolean(
    cfg && (cfg.preference !== 'external_first' || cfg.customIds.length > 0)
  );
  if (hasFrameRedundants || hasTrussRedundants) {
    tags.push('自訂贅力');
  }
  const eff = cfg?.effects;
  if (eff) {
    const hasSupportDisp = Object.values(eff.supportDisplacementsMm ?? {}).some(
      (d) =>
        Math.abs(d?.dx ?? 0) > 1e-9 ||
        Math.abs(d?.dy ?? 0) > 1e-9 ||
        Math.abs(d?.thetaMrad ?? 0) > 1e-9
    );
    if (hasSupportDisp) tags.push('支承位移');

    const hasUniformTemp = Object.values(eff.memberTempC ?? {}).some((v) => Math.abs(v) > 1e-9);
    const hasGradTemp = Object.values(eff.memberTempGradC ?? {}).some((v) => Math.abs(v) > 1e-9);
    if (hasUniformTemp || hasGradTemp) tags.push('溫差');

    const hasError = Object.values(eff.memberErrorsMm ?? {}).some((v) => Math.abs(v) > 1e-9);
    if (hasError) tags.push('桿差');
  }
  if (model.symbolicValues && Object.keys(model.symbolicValues).length > 0) {
    tags.push('代數載重');
  }
  if (model.members.some((m) => m.tensionOnly)) {
    tags.push('只受拉桿');
  }
  return tags;
}

export interface SavedFrameRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  model: FrameModel;
  /** Saved generalized Castigliano settings (redundant strategy/custom IDs, support displacements, temperature, fabrication errors) */
  castiglianoConfig?: TrussCastiglianoConfig;
  /** Last active solution method when this problem was saved */
  activeSolutionMethod?: FrameSolutionMethod;
  /** Last active workspace tab when this problem was saved */
  activeTab?: 'diagrams' | 'solutions' | 'influence' | 'compare';
  summary: {
    nodeCount: number;
    memberCount: number;
    indeterminacy: number;
    maxMoment: number;
    unitSystem: UnitSystem;
    paramTags?: string[];
  };
}
