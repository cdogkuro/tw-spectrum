export type MemberType = 'column' | 'beam' | 'brace';

export type LoadCaseCategory = 'gravity' | 'seismic' | 'wind' | 'combo' | 'modal';

export type ColorMapMode = 'dcRatio' | 'momentM3' | 'shearV2' | 'axialP' | 'displacement';

export type ActiveTab = 'viewport3d' | 'rebarCad';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface ModelMetadata {
  id: string;
  name: string;
  description: string;
  units: {
    force: string;
    length: string;
    moment: string;
    displacement: string;
  };
  designCode: string;
  source: 'demo' | 'bridge' | 'accdb' | 'midas' | 'json' | 'csv';
  timestamp: string;
  etabsVersion?: string;
}

export interface StoryDef {
  name: string;
  elevation: number; // meters
  height: number; // meters
}

export interface NodeDef {
  id: string;
  x: number; // meters
  y: number; // meters (plan Y in ETABS -> mapped to Z in Three.js)
  z: number; // meters (vertical elevation in ETABS -> mapped to Y in Three.js)
  story: string;
  isSupport?: boolean;
}

export interface EtabsGridLineDef {
  id: string; // e.g. 'X1', 'Y1-', 'A'
  direction: 'X' | 'Y';
  coord: number; // meters
}

export interface EtabsBeamDesignRecord {
  kind: 'beam';
  designCode?: string;
  /** Governing required longitudinal rebar areas in cm² (max of flexure & flexure+torsion) */
  asTopICm2: number;
  asBotICm2: number;
  asTopMCm2: number;
  asBotMCm2: number;
  asTopJCm2: number;
  asBotJCm2: number;
  /** Governing factored design moments from ETABS Flexure Envelope (kN·m, magnitudes) */
  muNegIKnm?: number;
  muPosIKnm?: number;
  muNegMKnm?: number;
  muPosMKnm?: number;
  muNegJKnm?: number;
  muPosJKnm?: number;
  /** Governing transverse shear+torsion rebar Av/s + 2At/s in cm²/cm */
  vRebarICm2PerCm?: number;
  vRebarMCm2PerCm?: number;
  vRebarJCm2PerCm?: number;
  /** Governing factored shears from ETABS Shear Envelope (kN, magnitudes) */
  vuIKn?: number;
  vuMKn?: number;
  vuJKn?: number;
  governingCombo?: string;
  summaryText: string;
}

export interface EtabsColumnDesignRecord {
  kind: 'column';
  designCode?: string;
  /** Governing required total longitudinal steel area As from ETABS PMM design (cm²) */
  asReqCm2: number;
  asMinCm2?: number;
  rebarRatioPct?: number;
  /** Governing biaxial forces from ETABS PMM & Shear Envelopes */
  puKn?: number;
  mMajorKnm?: number;
  mMinorKnm?: number;
  mBiaxialKnm?: number;
  vMajorKn?: number;
  vMinorKn?: number;
  /** Governing required transverse rebar Av/s (cm²/cm) */
  atMajorCm2PerCm?: number;
  atMinorCm2PerCm?: number;
  /** Beam-Column Capacity (Strong-Column / Weak-Beam) & Joint Shear Ratios from ETABS Joint Design */
  bcMajorRatio?: number;
  bcMinorRatio?: number;
  jsMajorRatio?: number;
  jsMinorRatio?: number;
  pmmCombo?: string;
  vCombo?: string;
  summaryText: string;
}

export type EtabsMemberDesignRecord = EtabsBeamDesignRecord | EtabsColumnDesignRecord;

export interface FrameDef {
  id: string;
  label: string;
  memberId?: string; // Optional Midas Gen Member ID (BeamMember / ColumnMember)
  type: MemberType;
  story: string;
  nodeI: string;
  nodeJ: string;
  section: string;
  material: string;
  fcKgfCm2?: number; // Member-specific concrete f'c (kgf/cm²) from Midas .mgn or ETABS .accdb
  fyKgfCm2?: number; // Member-specific main rebar yield fy (kgf/cm²) from Midas .mgn or ETABS .accdb
  fysKgfCm2?: number; // Member-specific stirrup yield fys (kgf/cm²) from Midas .mgn or ETABS .accdb
  coverCm?: number; // Member-specific concrete clear cover (cm) when provided by ETABS reinforcing table
  isSecondaryBeam?: boolean; // True when frame has hinged moment releases or SB/SBEAM designation
  endReleases?: { m3I: boolean; m3J: boolean; m2I?: boolean; m2J?: boolean };
  etabsDesign?: EtabsMemberDesignRecord; // Optional ETABS ACI concrete design summary/envelope for this frame
  width: number; // visual cross-section width (m, Midas Local y = B = Size[1])
  depth: number; // visual cross-section depth (m, Midas Local z = H = Size[0])
  length: number; // computed member length (m)
  betaAngleDeg?: number; // Midas Gen Beta Angle / ETABS Local Axis rotation angle (degrees)
}

export interface LoadCaseDef {
  id: string;
  name: string;
  category: LoadCaseCategory;
  description: string;
  period?: number; // seconds, for modal cases
}

export interface NodeDisplacement {
  ux: number; // mm (ETABS X)
  uy: number; // mm (ETABS Y)
  uz: number; // mm (ETABS Z vertical)
}

export interface StoryResponse {
  story: string;
  elevation: number; // m
  driftX: number; // dimensionless ratio e.g. 0.0038
  driftY: number; // dimensionless ratio
  shearX: number; // kN
  shearY: number; // kN
  overturningX: number; // kN·m
  overturningY: number; // kN·m
  maxDispX: number; // mm
  maxDispY: number; // mm
}

export interface ForceStation {
  ratio: number; // 0, 0.25, 0.5, 0.75, 1.0
  dist: number; // m
  p: number; // kN (negative = compression, positive = tension)
  v2: number; // kN
  m3: number; // kN·m
  v3?: number; // kN (minor-axis shear)
  m2?: number; // kN·m (minor-axis moment)
  t?: number; // kN·m (torsion)
  m3Pos?: number; // max positive M3 envelope at this station (kN·m)
  m3Neg?: number; // min negative M3 envelope at this station (kN·m)
}

export interface FrameForceResult {
  frameId: string;
  maxP: number; // signed governing axial force (kN)
  maxV2: number; // signed governing major shear (kN)
  maxM3: number; // signed governing major moment (kN·m)
  maxV3?: number; // signed governing minor shear (kN)
  maxM2?: number; // signed governing minor moment (kN·m)
  maxT?: number; // signed governing torsion (kN·m)
  dcRatio: number; // Design Demand/Capacity ratio
  pmmRatio: number; // Flexural-axial interaction ratio
  shearRatio: number; // Shear D/C ratio
  governingNote: string;
  stations: ForceStation[];
}

export interface ModalMode {
  mode: number;
  period: number; // sec
  frequency: number; // Hz
  ux: number; // % (0-100)
  uy: number; // % (0-100)
  rz: number; // % (0-100)
  sumUx: number; // %
  sumUy: number; // %
  sumRz: number; // %
  dominantDirection: 'X 平動' | 'Y 平動' | 'Z 扭轉' | '耦合振型';
}

export interface CaseResults {
  caseId: string;
  baseShearX: number; // kN
  baseShearY: number; // kN
  maxRoofDispX: number; // mm
  maxRoofDispY: number; // mm
  maxDriftX: number;
  maxDriftY: number;
  nodeDisplacements: Record<string, NodeDisplacement>;
  storyResponses: StoryResponse[];
  frameForces: Record<string, FrameForceResult>;
}

export interface WallDef {
  id: string;
  label: string;
  story: string;
  nodeIds: string[]; // 3 or 4 corner node IDs
  thickness: number; // m
}

export interface MidasBarLayer {
  rebarName: string; // e.g. 'D22', 'D19', '#7'
  number: number; // bar count in this layer
  diameterMm: number; // e.g. 22
  layer: number; // 1 = outer, 2 = inner
}

export interface MidasStirrupInfo {
  rebarName: string; // e.g. 'D13', 'D10'
  number: number; // legs count
  spacingCm: number; // cm (converted from m)
  diameterMm: number;
}

export interface MidasBeamSectionRebar {
  topCornerBars: MidasBarLayer[];
  topMiddleBars: MidasBarLayer[];
  bottomBars: MidasBarLayer[];
  sideBar?: { rebarName: string; number: number; diameterMm: number };
  mainStirrup?: MidasStirrupInfo;
  secondaryStirrup?: MidasStirrupInfo;
  reqAsTopCornerCm2?: number;
  reqAsTopMiddleCm2?: number;
  reqAsBottomCm2?: number;
  reqAsTorsionCm2?: number;
  reqAsStirrupCm2?: number;
}

export interface MidasBeamRebarDesign {
  kind: 'beam';
  memberId: number;
  coverTopCm: number;
  coverBottomCm: number;
  coverSideCm: number;
  iSection: MidasBeamSectionRebar;
  mSection: MidasBeamSectionRebar;
  jSection: MidasBeamSectionRebar;
  summaryText: string;
}

export interface MidasColumnRebarDesign {
  kind: 'column';
  memberId: number;
  coverCm: number;
  cornerBar: { rebarName: string; number: number; diameterMm: number };
  midMajorAxisBar: { rebarName: string; number: number; diameterMm: number };
  midMinorAxisBar: { rebarName: string; number: number; diameterMm: number };
  majorStirrup?: MidasStirrupInfo;
  minorStirrup?: MidasStirrupInfo;
  majorStirrupMid?: MidasStirrupInfo;
  minorStirrupMid?: MidasStirrupInfo;
  lcrEndICm?: number;
  lcrEndJCm?: number;
  reqCornerAsCm2?: number;
  reqMajorAxisAsCm2?: number;
  reqMinorAxisAsCm2?: number;
  reqStirrupAsCm2?: number;
  summaryText: string;
}

export type MidasMemberRebarDesign = MidasBeamRebarDesign | MidasColumnRebarDesign;

/**
 * Midas Gen RC Design rebar grouping mode:
 * - 'property': Sorted by Property (RcDesignBeamSectTable / RcDesignColumnSectTable — unified per Section ID, matches MIDAS DShop)
 * - 'member': Sorted by Member (RcDesignBeamTable / RcDesignColumnTable — individual per BeamMember / ColumnMember)
 */
export type MidasRebarSortMode = 'property' | 'member';

export interface MidasMaterialSummary {
  id?: number;
  name: string;
  fcMpa: number;
  fcKgfCm2: number;
  mainRebarGrade: string; // e.g. 'SD420', 'SD420W'
  subRebarGrade: string; // e.g. 'SD420', 'SD280W'
  fyKgfCm2?: number; // main bar yield strength fy (kgf/cm²)
  fysKgfCm2?: number; // stirrup yield strength fys / fyt (kgf/cm²)
  designCode: string; // e.g. 'TWN-USD112'
  rebarCode?: string; // e.g. 'CNS560(RC)'
}

export interface StructuralModel {
  metadata: ModelMetadata;
  stories: StoryDef[];
  nodes: NodeDef[];
  frames: FrameDef[];
  walls?: WallDef[];
  loadCases: LoadCaseDef[];
  resultsByCase: Record<string, CaseResults>;
  modalData: ModalMode[];
  /** Legacy / default combined map (backward compatible with previously saved projects) */
  midasRebarByFrame?: Record<string, MidasMemberRebarDesign>;
  /** Midas Gen "Sorted by Property" rebar (RcDesignBeamSectTable / RcDesignColumnSectTable) */
  midasRebarByProperty?: Record<string, MidasMemberRebarDesign>;
  /** Midas Gen "Sorted by Member" rebar (RcDesignBeamTable / RcDesignColumnTable) */
  midasRebarByMember?: Record<string, MidasMemberRebarDesign>;
  midasMaterial?: MidasMaterialSummary;
  /** All concrete design materials from Midas Gen .mgn DesignMaterialTable */
  midasMaterials?: MidasMaterialSummary[];
  /** Explicit grid lines parsed from ETABS Grid Definitions - Grid Lines */
  etabsGridLines?: EtabsGridLineDef[];
  /** Dominant concrete & rebar material summary parsed from ETABS Material Properties tables */
  etabsMaterial?: MidasMaterialSummary;
  /** All concrete design materials used by frames in ETABS .accdb */
  etabsMaterials?: MidasMaterialSummary[];
}

export function hasMidasRebarData(model: StructuralModel): boolean {
  return Boolean(
    (model.midasRebarByProperty && Object.keys(model.midasRebarByProperty).length > 0) ||
      (model.midasRebarByMember && Object.keys(model.midasRebarByMember).length > 0) ||
      (model.midasRebarByFrame && Object.keys(model.midasRebarByFrame).length > 0)
  );
}

export function getMidasRebarMap(
  model: StructuralModel,
  sortMode: MidasRebarSortMode = 'property'
): Record<string, MidasMemberRebarDesign> | undefined {
  if (sortMode === 'member') {
    if (model.midasRebarByMember && Object.keys(model.midasRebarByMember).length > 0) {
      return model.midasRebarByMember;
    }
    return model.midasRebarByFrame || model.midasRebarByProperty;
  }
  if (model.midasRebarByProperty && Object.keys(model.midasRebarByProperty).length > 0) {
    return model.midasRebarByProperty;
  }
  return model.midasRebarByFrame || model.midasRebarByMember;
}

export function getMidasRebarForFrame(
  model: StructuralModel,
  frameId: string,
  sortMode: MidasRebarSortMode = 'property'
): MidasMemberRebarDesign | undefined {
  if (sortMode === 'member') {
    return (
      model.midasRebarByMember?.[frameId] ??
      model.midasRebarByFrame?.[frameId] ??
      model.midasRebarByProperty?.[frameId]
    );
  }
  return (
    model.midasRebarByProperty?.[frameId] ??
    model.midasRebarByFrame?.[frameId] ??
    model.midasRebarByMember?.[frameId]
  );
}

export interface LocalSnapshot {
  id: string;
  name: string;
  savedAt: string;
  storyCount: number;
  frameCount: number;
  source: ModelMetadata['source'];
  model: StructuralModel;
}

export function getCheckStatus(dcRatio: number): CheckStatus {
  if (dcRatio > 1.0) return 'fail';
  if (dcRatio >= 0.85) return 'warn';
  return 'ok';
}

export function getCheckStatusLabel(status: CheckStatus): string {
  switch (status) {
    case 'fail':
      return '超限';
    case 'warn':
      return '警示';
    case 'ok':
      return '合格';
  }
}

/**
 * Maps a normalized value t in [0, 1] onto an engineering thermal-spectral ramp
 * (Cool Cyan -> Emerald -> Amber -> Crimson), calibrated for dark CAD visibility.
 */
export function sampleEngineeringColorHex(t: number, isDcMode = false): string {
  const clamped = Math.max(0, Math.min(1, t));

  if (isDcMode) {
    // Direct D/C mapping where t = dcRatio / 1.2
    const dc = t * 1.2;
    if (dc > 1.0) return '#ef4444'; // Crimson (Overstressed)
    if (dc >= 0.85) return '#f59e0b'; // Amber (Warning)
    if (dc >= 0.65) return '#eab308'; // Yellow
    if (dc >= 0.4) return '#10b981'; // Emerald
    if (dc >= 0.2) return '#06b6d4'; // Cyan
    return '#3b82f6'; // Deep Blue (Low utilization)
  }

  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [56, 189, 248]], // #38BDF8 sky
    [0.33, [16, 185, 129]], // #10B981 emerald
    [0.66, [245, 158, 11]], // #F59E0B amber
    [1.0, [239, 68, 68]], // #EF4444 red
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (clamped >= t0 && clamped <= t1) {
      const local = (clamped - t0) / (t1 - t0 || 1);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * local);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * local);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * local);
      return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
    }
  }
  return '#ef4444';
}
