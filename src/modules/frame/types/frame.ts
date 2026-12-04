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
  | 'hinge'       // 內鉸接（釋放 M=0，傳遞 N, V）
  | 'roller'      // 內滾接（釋放 N=0, M=0，僅傳遞剪力 V）
  | 'slide_shear' // 內剪力滑接（釋放 V=0，傳遞 N, M）
  | 'slide_axial'; // 內軸向滑接（釋放 N=0，傳遞 V, M）

export type NodeInternalJoint = MemberEndRelease;

export type UnitSystem = 'kN-m' | 'tf-m';

export type MemberLoadType = 'udl' | 'point' | 'moment' | 'linear';

export type LoadDirection = 'global_y' | 'global_x' | 'local_perp';

export type QueryDof = 'ux' | 'uy' | 'theta';

export type FrameSolutionMethod =
  | 'slope_deflection'
  | 'moment_distribution'
  | 'matrix_stiffness'
  | 'consistent_deformation'
  | 'least_work'
  | 'unit_load'
  | 'castigliano';

export interface FrameNode {
  id: string;
  x: number;
  y: number;
  support: SupportType;
  /** Internal joint connection form at this node (default: 'rigid') */
  internalJoint?: NodeInternalJoint;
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
}

export interface NodalLoad {
  id: string;
  nodeId: string;
  /** Global +X force (right positive) */
  fx: number;
  /** Global +Y force (up positive) */
  fy: number;
  /** Global +Z moment (CCW positive) */
  mz: number;
}

export interface MemberLoad {
  id: string;
  memberId: string;
  type: MemberLoadType;
  /**
   * global_y: positive value means DOWNWARD (-Y)
   * global_x: positive value means RIGHTWARD (+X)
   * local_perp: positive value means along local -y (downward for horizontal L->R beam, rightward for bottom->top column)
   */
  direction: LoadDirection;
  /** Intensity w (for udl) or magnitude P (for point) or moment M (for moment, CCW positive) */
  w: number;
  /** Distance from start node along member (for point / moment loads) */
  a?: number;
  /** End intensity w2 (for linear/trapezoidal load; start intensity is w) */
  w2?: number;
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
  EI: number;
  EA: number;
  hingeStart: boolean;
  hingeEnd: boolean;
  releaseStart: MemberEndRelease;
  releaseEnd: MemberEndRelease;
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
  memberSummaries: Array<{
    memberId: string;
    startNodeId: string;
    endNodeId: string;
    length: number;
    angleDeg: number;
    cos: number;
    sin: number;
    dofMap: string[];
    kLocal: number[][];
    kGlobal: number[][];
    femLocal: number[];
    endForcesLocal: number[];
  }>;
}

export interface SwayModeInfo {
  index: number;
  symbol: string;
  description: string;
  /** Nodal translational displacement pattern for unit sway [ux0, uy0, ux1, uy1, ...] */
  nodalPattern: Record<string, { ux: number; uy: number }>;
  /** Chord rotation psi_m = (v_j - v_i) / L for unit sway on each member */
  memberChordRotations: Record<string, number>;
}

export interface SlopeDeflectionMemberEq {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
  hingeMode: 'both_fixed' | 'start_hinged' | 'end_hinged' | 'both_hinged' | 'shear_released';
  femIJ: number;
  femJI: number;
  femFormulaNote: string;
  eqIJLatex: string;
  eqJILatex: string;
  finalMIJ: number;
  finalMJI: number;
}

export interface SlopeDeflectionDerivation {
  applicable: boolean;
  warning?: string;
  unknownSymbols: string[];
  unknownDescriptions: string[];
  unknownValuesEI: number[];
  unknownValuesActual: number[];
  swayModes: SwayModeInfo[];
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
  isPinModified: boolean;
  isSpring?: boolean;
}

export interface SyntheticMdSwayModeParam {
  modeIndex: number;
  symbol: string;
  swaySymbol: string;
  description: string;
  scaleEI: number;
  relationLatex: string;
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
  type: 'df' | 'cof' | 'fem' | 'sway_expr' | 'sway_val' | 'dist' | 'co' | 'total';
  values?: Record<string, number>;
  textValues?: Record<string, string>;
}

export interface MomentDistributionDerivation {
  applicable: boolean;
  warning?: string;
  hasSway: boolean;
  jointStiffnessTable: Array<{
    nodeId: string;
    support: SupportType;
    sumKRel: number;
    members: Array<{
      memberId: string;
      farNodeId: string;
      length: number;
      iRel: number;
      stiffnessFactor: number;
      stiffnessFormula: string;
      df: number;
      cof: number;
      isPinModified: boolean;
      isSpring?: boolean;
    }>;
  }>;
  jointUnknowns: SyntheticMdJointUnknown[];
  swayParams: SyntheticMdSwayModeParam[];
  twoJointLoopNote?: {
    jointA: string;
    jointB: string;
    ratio: number;
    formulaLatex: string;
  };
  equations: SyntheticMdEquation[];
  columns: SyntheticMdColumn[];
  tableRows: SyntheticMdTableRow[];
  jointBalanceChecks: Array<{
    nodeId: string;
    sumMoment: number;
    externalMomentCW: number;
    residual: number;
  }>;
  endMoments: Record<string, { mij: number; mji: number }>;
  /** Reconstructed nodal displacements & rotations (ux right+, uy up+, theta CCW+) */
  nodalDisplacements: Record<string, { ux: number; uy: number; theta: number }>;
}

export interface RedundantSpec {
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
    | 'member_hinge_end';
  targetId: string;
  unit: string;
  solvedValue: number;
  /** Elastic spring stiffness k if this redundant is a released spring */
  springStiffness?: number;
}

export interface MemberIntegralDetail {
  memberId: string;
  startNodeId: string;
  endNodeId: string;
  length: number;
  iRel: number;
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
}

export interface FrameAnalysisResult {
  model: FrameModel;
  nodes: NodeResult[];
  members: MemberResult[];
  staticCheck: StaticCheckSummary;
  matrixDerivation: MatrixStiffnessDerivation;
  slopeDeflection: SlopeDeflectionDerivation;
  momentDistribution: MomentDistributionDerivation;
  forceEnergy: ForceEnergyDerivation;
}

export interface SavedFrameRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  model: FrameModel;
  summary: {
    nodeCount: number;
    memberCount: number;
    indeterminacy: number;
    maxMoment: number;
    unitSystem: UnitSystem;
  };
}
