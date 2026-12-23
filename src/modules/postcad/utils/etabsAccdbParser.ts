import { Buffer } from 'buffer';
import MDBReader from 'mdb-reader';
import {
  CaseResults,
  ForceStation,
  FrameDef,
  FrameForceResult,
  LoadCaseCategory,
  LoadCaseDef,
  MemberType,
  ModalMode,
  NodeDef,
  NodeDisplacement,
  StoryDef,
  StoryResponse,
  StructuralModel,
  WallDef,
} from '../types/structural';

// Ensure Buffer is globally available for mdb-reader browser decompression
if (typeof globalThis !== 'undefined' && !(globalThis as unknown as { Buffer?: typeof Buffer }).Buffer) {
  (globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}

export type EtabsUnitSystem =
  | 'tf_m'
  | 'tf_cm'
  | 'kgf_cm'
  | 'kgf_m'
  | 'kN_m'
  | 'kN_mm'
  | 'N_mm'
  | 'kip_ft'
  | 'kip_in';

export interface UnitFactors {
  label: string;
  forceToKn: number;
  lengthToM: number;
  momentToKnm: number;
  dispToMm: number;
}

export const ETABS_UNIT_SYSTEMS: Record<EtabsUnitSystem, UnitFactors> = {
  tf_m: {
    label: 'tf, m (台灣 ETABS 常用)',
    forceToKn: 9.80665,
    lengthToM: 1,
    momentToKnm: 9.80665,
    dispToMm: 1000,
  },
  tf_cm: {
    label: 'tf, cm (台灣常見單位)',
    forceToKn: 9.80665,
    lengthToM: 0.01,
    momentToKnm: 0.0980665,
    dispToMm: 10,
  },
  kgf_cm: {
    label: 'kgf, cm',
    forceToKn: 0.00980665,
    lengthToM: 0.01,
    momentToKnm: 0.0000980665,
    dispToMm: 10,
  },
  kgf_m: {
    label: 'kgf, m',
    forceToKn: 0.00980665,
    lengthToM: 1,
    momentToKnm: 0.00980665,
    dispToMm: 1000,
  },
  kN_m: {
    label: 'kN, m (國際公制 SI)',
    forceToKn: 1,
    lengthToM: 1,
    momentToKnm: 1,
    dispToMm: 1000,
  },
  kN_mm: {
    label: 'kN, mm',
    forceToKn: 1,
    lengthToM: 0.001,
    momentToKnm: 0.001,
    dispToMm: 1,
  },
  N_mm: {
    label: 'N, mm',
    forceToKn: 0.001,
    lengthToM: 0.001,
    momentToKnm: 0.000001,
    dispToMm: 1,
  },
  kip_ft: {
    label: 'kip, ft (美制)',
    forceToKn: 4.44822,
    lengthToM: 0.3048,
    momentToKnm: 1.35582,
    dispToMm: 304.8,
  },
  kip_in: {
    label: 'kip, in (美制)',
    forceToKn: 4.44822,
    lengthToM: 0.0254,
    momentToKnm: 0.112985,
    dispToMm: 25.4,
  },
};

export interface AccdbTableHit {
  role: string;
  tableName: string;
  rowCount: number;
  columns: string[];
}

export interface AccdbInspection {
  fileName: string;
  fileSizeBytes: number;
  allTableNames: string[];
  detectedTables: AccdbTableHit[];
  detectedUnits: EtabsUnitSystem;
  detectedUnitNote: string;
  availableCases: string[];
  hasExactGeometry: boolean;
  hasAnyForces: boolean;
  hasWalls: boolean;
  etabsVersionHint?: string;
}

export interface AccdbParseDiagnostics {
  usedSyntheticGeometry: boolean;
  nodeCount: number;
  beamCount: number;
  columnCount: number;
  braceCount: number;
  wallCount: number;
  skippedMissingNode: number;
  skippedZeroLength: number;
  zMinM: number;
  zMaxM: number;
  xSpanM: number;
  ySpanM: number;
  warnings: string[];
}

type RawRow = Record<string, unknown>;

function normalizeTableKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Strips parenthetical unit suffixes like "X (m)" or "M3 (tf-m)" before normalizing column names.
 */
function normalizeColKey(name: string): string {
  return name
    .replace(/\([^)]*\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Strict, Access-64-char-safe ETABS table matcher (avoids false short-name collisions).
 */
function findTableName(tableNames: string[], candidates: string[]): string | null {
  const normList = tableNames.map((orig) => ({ orig, norm: normalizeTableKey(orig) }));

  // Pass 1: exact normalized match
  for (const cand of candidates) {
    const nc = normalizeTableKey(cand);
    const exact = normList.find((t) => t.norm === nc);
    if (exact) return exact.orig;
  }

  // Pass 2: prefix match (supports MS Access 64-character table name truncation)
  for (const cand of candidates) {
    const nc = normalizeTableKey(cand);
    if (nc.length < 10) continue;
    const pref = normList.find(
      (t) => (t.norm.length >= 16 && nc.startsWith(t.norm)) || t.norm.startsWith(nc)
    );
    if (pref) return pref.orig;
  }

  // Pass 3: table name contains candidate (never candidate contains short table name)
  for (const cand of candidates) {
    const nc = normalizeTableKey(cand);
    if (nc.length < 12) continue;
    const sub = normList.find((t) => t.norm.includes(nc));
    if (sub) return sub.orig;
  }

  return null;
}

function findAllTables(tableNames: string[], candidateGroups: string[][]): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const group of candidateGroups) {
    const hit = findTableName(tableNames, group);
    if (hit && !seen.has(hit)) {
      seen.add(hit);
      found.push(hit);
    }
  }
  return found;
}

function readTableRows(reader: MDBReader, tableName: string | null): RawRow[] {
  if (!tableName) return [];
  try {
    const table = reader.getTable(tableName);
    return table.getData() as RawRow[];
  } catch {
    return [];
  }
}

function readTableColumns(reader: MDBReader, tableName: string): string[] {
  try {
    return reader.getTable(tableName).getColumnNames();
  } catch {
    return [];
  }
}

function getField(row: RawRow, aliases: string[]): unknown {
  // Fast exact key check
  for (const alias of aliases) {
    if (alias in row && row[alias] !== undefined && row[alias] !== null && row[alias] !== '') {
      return row[alias];
    }
  }
  // Normalized + unit-stripped check
  const normAliases = aliases.map(normalizeColKey);
  const keys = Object.keys(row);
  for (const k of keys) {
    const nk = normalizeColKey(k);
    if (normAliases.includes(nk) && row[k] !== undefined && row[k] !== null && row[k] !== '') {
      return row[k];
    }
  }
  return undefined;
}

function cleanId(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return '';
    return Number.isInteger(val) ? String(val) : String(val);
  }
  const s = String(val).trim();
  // Normalize Access numeric strings like "12.0" -> "12"
  if (/^\d+\.0+$/.test(s)) {
    return s.replace(/\.0+$/, '');
  }
  return s;
}

function getStr(row: RawRow, aliases: string[], fallback = ''): string {
  const v = getField(row, aliases);
  if (v === undefined || v === null) return fallback;
  const s = cleanId(v);
  return s || fallback;
}

function getNumStrict(row: RawRow, aliases: string[]): number | null {
  const v = getField(row, aliases);
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

function getNum(row: RawRow, aliases: string[], fallback = 0): number {
  const v = getNumStrict(row, aliases);
  return v !== null ? v : fallback;
}

/**
 * Detects whether a row is an ETABS unit-label metadata row (e.g. X="m", Y="m", Height="m").
 */
function isUnitMetaRow(row: RawRow): boolean {
  const vals = Object.values(row)
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => String(v).trim().toLowerCase());
  if (vals.length === 0) return false;
  const unitTokens = new Set([
    'm',
    'cm',
    'mm',
    'ft',
    'in',
    'kn',
    'tonf',
    'tf',
    'kgf',
    'kip',
    'kn-m',
    'tonf-m',
    'tf-m',
    'kgf-cm',
    'kn-mm',
    'sec',
    'unitless',
    'rad',
    'deg',
  ]);
  const unitMatches = vals.filter((v) => unitTokens.has(v)).length;
  return unitMatches >= 2 && unitMatches >= vals.length * 0.6;
}

function inferLoadCaseCategory(name: string): LoadCaseCategory {
  const u = name.toUpperCase();
  if (u.includes('MODAL') || u.includes('MODE')) return 'modal';
  if (
    u.includes('COMB') ||
    u.includes('ENV') ||
    u.includes('UDCON') ||
    u.includes('DCON') ||
    u.includes('DSTL') ||
    u.includes('+')
  ) {
    return 'combo';
  }
  if (
    u.includes('EQ') ||
    u.includes('EX') ||
    u.includes('EY') ||
    u.includes('SEIS') ||
    u.includes('SPEC') ||
    u.includes('RS')
  ) {
    return 'seismic';
  }
  if (u.includes('WIND') || u.includes('WL') || u.includes('WX') || u.includes('WY')) {
    return 'wind';
  }
  return 'gravity';
}

function parseUnitString(text: string): EtabsUnitSystem | null {
  const tokens = text
    .toLowerCase()
    .split(/[\s,;/|]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const has = (tok: string) => tokens.includes(tok);
  const hasSub = (sub: string) => tokens.some((t) => t === sub || t.startsWith(sub + '-') || t.endsWith('-' + sub));

  const isTonf = has('tonf') || has('tf') || hasSub('tonf') || hasSub('tf');
  const isKgf = has('kgf') || hasSub('kgf');
  const isKn = has('kn') || hasSub('kn');
  const isN = has('n');
  const isKip = has('kip') || has('kips') || hasSub('kip');

  const isMm = has('mm') || hasSub('mm');
  const isCm = has('cm') || hasSub('cm');
  const isM = has('m') || hasSub('m');
  const isIn = has('in') || hasSub('in');
  const isFt = has('ft') || hasSub('ft');

  if (isTonf) return isCm ? 'tf_cm' : 'tf_m';
  if (isKgf) return isCm ? 'kgf_cm' : 'kgf_m';
  if (isKn) return isMm ? 'kN_mm' : 'kN_m';
  if (isN && isMm) return 'N_mm';
  if (isKip) return isIn ? 'kip_in' : 'kip_ft';
  if (isMm) return 'kN_mm';
  if (isCm) return 'tf_cm';
  if (isFt) return 'kip_ft';
  if (isM) return 'kN_m';
  return null;
}

function detectUnitSystemAndVersion(
  reader: MDBReader,
  tableNames: string[]
): { unit: EtabsUnitSystem; note: string; version?: string } {
  let version: string | undefined;

  const progTbl = findTableName(tableNames, ['Program Control', 'Active Units', 'Database Units']);
  const rows = readTableRows(reader, progTbl);
  for (const r of rows) {
    const verStr = getStr(r, ['Version', 'ProgramVersion', 'ProgVersion']);
    const progName = getStr(r, ['ProgramName', 'Program Name']);
    if (verStr || progName) {
      version = [progName, verStr].filter(Boolean).join(' ').trim();
    }

    const currUnits = getStr(r, ['CurrUnits', 'Current Units', 'Units', 'Database Units']);
    if (currUnits) {
      const parsed = parseUnitString(currUnits);
      if (parsed) {
        return {
          unit: parsed,
          note: `由 Program Control 自動偵測：${currUnits} → ${ETABS_UNIT_SYSTEMS[parsed].label}`,
          version,
        };
      }
    }

    const forceU = getStr(r, ['Force Units', 'ForceUnit']);
    const lenU = getStr(r, ['Length Units', 'LengthUnit']);
    if (forceU || lenU) {
      const parsed = parseUnitString(`${forceU}, ${lenU}`);
      if (parsed) {
        return {
          unit: parsed,
          note: `由資料庫單位表自動偵測：${forceU}, ${lenU}`,
          version,
        };
      }
    }
  }

  // Fallback heuristic: inspect Story Definitions raw height values to catch mm / cm vs m!
  const storyTbl = findTableName(tableNames, ['Story Definitions', 'Story Data', 'Tower and Base Story Definitions']);
  const storyRows = readTableRows(reader, storyTbl);
  const rawHeights: number[] = [];
  for (const r of storyRows) {
    if (isUnitMetaRow(r)) continue;
    const h = getNumStrict(r, ['Height', 'StoryHeight', 'H']);
    if (h !== null && h > 0) rawHeights.push(h);
  }
  if (rawHeights.length > 0) {
    rawHeights.sort((a, b) => a - b);
    const med = rawHeights[Math.floor(rawHeights.length / 2)];
    if (med >= 1500) {
      return {
        unit: 'kN_mm',
        note: `依樓層高度數值（中位數 ${med}）推斷長度單位為 mm，若力單位不同請手動調整`,
        version,
      };
    }
    if (med >= 150) {
      return {
        unit: 'tf_cm',
        note: `依樓層高度數值（中位數 ${med}）推斷長度單位為 cm，若力單位不同請手動調整`,
        version,
      };
    }
  }

  return {
    unit: 'tf_m',
    note: '未偵測到 Program Control 單位表，預設為 tf, m（若尺寸異常請核對 ETABS 匯出單位並切換）',
    version,
  };
}

function createReaderFromBytes(bytes: ArrayBuffer): MDBReader {
  const buf = Buffer.from(bytes);
  try {
    return new MDBReader(buf);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`無法讀取 Access 資料庫檔案，請確認為有效的未加密 .accdb 或 .mdb 檔。(${msg})`);
  }
}

/**
 * Step 1: Quickly inspects an uploaded ETABS .accdb / .mdb file to report detected tables,
 * actual column headers, unit system, and available load cases before building the full 3D model.
 */
export function inspectEtabsAccdb(bytes: ArrayBuffer, fileName: string): AccdbInspection {
  const reader = createReaderFromBytes(bytes);
  const allTableNames = reader.getTableNames();

  const roleMap: Array<[string, string[]]> = [
    ['程式與單位 (Program)', ['Program Control', 'Active Units', 'Database Units']],
    ['樓層定義 (Stories)', ['Story Definitions', 'Story Data', 'Tower and Base Story Definitions']],
    ['節點幾何 (Point Conn)', ['Point Object Connectivity', 'Point Coordinates']],
    ['節點座標 (Joint Coord)', ['Joint Coordinates', 'Objects and Elements - Joints']],
    ['梁構件幾何 (Beams)', ['Beam Object Connectivity']],
    ['柱構件幾何 (Columns)', ['Column Object Connectivity']],
    ['斜撐幾何 (Braces)', ['Brace Object Connectivity']],
    ['桿件幾何總表 (Frames)', ['Frame Object Connectivity', 'Objects and Elements - Frames']],
    ['剪力牆幾何 (Walls)', ['Wall Object Connectivity', 'Area Object Connectivity', 'Objects and Elements - Areas']],
    ['構件斷面指定 (Sections)', ['Frame Assignments - Section Properties', 'Frame Section Assignments', 'Frame Assignments - Summary']],
    ['矩形混凝土斷面 (RC Sec)', ['Frame Section Property Definitions - Concrete Rectangular', 'Frame Section Property Definitions - Summary']],
    ['梁桿件內力 (Beam Forces)', ['Element Forces - Beams']],
    ['柱桿件內力 (Column Forces)', ['Element Forces - Columns']],
    ['斜撐內力 (Brace Forces)', ['Element Forces - Braces']],
    ['桿件內力總表 (Frame Forces)', ['Element Forces - Frames']],
    ['層間位移角 (Story Drifts)', ['Story Drifts']],
    ['樓層剪力 (Story Forces)', ['Story Forces']],
    ['基底反力 (Base Reactions)', ['Base Reactions']],
    ['節點位移 (Joint Displ)', ['Joint Displacements']],
    ['振態質量比 (Modal)', ['Modal Participating Mass Ratios']],
  ];

  const detectedTables: AccdbTableHit[] = [];
  const usedTableNames = new Set<string>();

  for (const [role, candidates] of roleMap) {
    const found = findTableName(allTableNames, candidates);
    if (found && !usedTableNames.has(found)) {
      usedTableNames.add(found);
      let rowCount = 0;
      let columns: string[] = [];
      try {
        const tbl = reader.getTable(found);
        rowCount = tbl.rowCount;
        columns = tbl.getColumnNames();
      } catch {
        rowCount = 0;
      }
      if (rowCount > 0) {
        detectedTables.push({ role, tableName: found, rowCount, columns });
      }
    }
  }

  // Collect available Output Cases from force/drift tables
  const caseSet = new Set<string>();
  const probeTables = [
    findTableName(allTableNames, ['Element Forces - Beams']),
    findTableName(allTableNames, ['Element Forces - Columns']),
    findTableName(allTableNames, ['Element Forces - Braces']),
    findTableName(allTableNames, ['Element Forces - Frames']),
    findTableName(allTableNames, ['Story Drifts']),
    findTableName(allTableNames, ['Story Forces']),
    findTableName(allTableNames, ['Joint Displacements']),
  ];

  for (const tbl of probeTables) {
    if (!tbl) continue;
    const rows = readTableRows(reader, tbl);
    for (let i = 0; i < rows.length; i++) {
      if (i === 0 && isUnitMetaRow(rows[i])) continue;
      const c = getStr(rows[i], ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case', 'LoadCase']);
      if (c) caseSet.add(c);
    }
  }

  const { unit, note, version } = detectUnitSystemAndVersion(reader, allTableNames);

  const hasPoints = Boolean(
    findTableName(allTableNames, [
      'Point Object Connectivity',
      'Point Coordinates',
      'Joint Coordinates',
      'Objects and Elements - Joints',
    ])
  );
  const hasConn = Boolean(
    findTableName(allTableNames, [
      'Beam Object Connectivity',
      'Column Object Connectivity',
      'Brace Object Connectivity',
      'Frame Object Connectivity',
      'Objects and Elements - Frames',
    ])
  );
  const hasWalls = Boolean(
    findTableName(allTableNames, [
      'Wall Object Connectivity',
      'Area Object Connectivity',
      'Objects and Elements - Areas',
    ])
  );
  const hasAnyForces = Boolean(
    findTableName(allTableNames, [
      'Element Forces - Beams',
      'Element Forces - Columns',
      'Element Forces - Braces',
      'Element Forces - Frames',
      'Story Drifts',
      'Story Forces',
    ])
  );

  return {
    fileName,
    fileSizeBytes: bytes.byteLength,
    allTableNames,
    detectedTables,
    detectedUnits: unit,
    detectedUnitNote: note,
    availableCases: Array.from(caseSet),
    hasExactGeometry: hasPoints && (hasConn || hasWalls),
    hasAnyForces,
    hasWalls,
    etabsVersionHint: version,
  };
}

/**
 * Step 2: Parses an ETABS v18–v23 .accdb / .mdb file into a full FrameScope StructuralModel
 * with comprehensive diagnostics.
 */
export function parseEtabsAccdbToModel(
  bytes: ArrayBuffer,
  fileName: string,
  unitSystem: EtabsUnitSystem,
  selectedCases?: string[]
): { model: StructuralModel; diagnostics: AccdbParseDiagnostics } {
  const reader = createReaderFromBytes(bytes);
  const allTables = reader.getTableNames();
  const uf = ETABS_UNIT_SYSTEMS[unitSystem];
  const warnings: string[] = [];

  // Read Element Forces / Drifts early (also helps discover stories & labels when needed)
  const beamForceRows = readTableRows(reader, findTableName(allTables, ['Element Forces - Beams'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const colForceRows = readTableRows(reader, findTableName(allTables, ['Element Forces - Columns'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const braceForceRows = readTableRows(reader, findTableName(allTables, ['Element Forces - Braces'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const genericFrameForceRows = readTableRows(reader, findTableName(allTables, ['Element Forces - Frames'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const driftRows = readTableRows(reader, findTableName(allTables, ['Story Drifts'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const storyForceRows = readTableRows(reader, findTableName(allTables, ['Story Forces'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const baseReactRows = readTableRows(reader, findTableName(allTables, ['Base Reactions'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const jointDispRows = readTableRows(reader, findTableName(allTables, ['Joint Displacements'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const modalRows = readTableRows(reader, findTableName(allTables, ['Modal Participating Mass Ratios'])).filter(
    (r) => !isUnitMetaRow(r)
  );

  // 1. Read Stories & optional BASE elevation
  const storyTbl = findTableName(allTables, [
    'Story Definitions',
    'Story Data',
    'Tower and Base Story Definitions',
  ]);
  const storyRows = readTableRows(reader, storyTbl).filter((r) => !isUnitMetaRow(r));
  const storiesRaw: StoryDef[] = [];
  let explicitBaseElev: number | null = null;

  for (const r of storyRows) {
    const name = getStr(r, ['Name', 'Story', 'StoryName']);
    if (!name) continue;
    const elevVal = getNumStrict(r, ['Elevation', 'Elev', 'Z', 'Base Elevation', 'BaseElev']);
    if (name.toUpperCase() === 'BASE') {
      if (elevVal !== null) explicitBaseElev = elevVal * uf.lengthToM;
      continue;
    }
    const hRaw = getNumStrict(r, ['Height', 'StoryHeight', 'H']);
    const h = hRaw !== null && hRaw > 0 ? hRaw * uf.lengthToM : 3.6;
    storiesRaw.push({
      name,
      height: Number(Math.max(h, 0.5).toFixed(3)),
      elevation: elevVal !== null ? Number((elevVal * uf.lengthToM).toFixed(3)) : NaN,
    });
  }

  // Also check Tower and Base Story Definitions specifically for Base Elevation if not yet found
  if (explicitBaseElev === null) {
    const towerTbl = findTableName(allTables, ['Tower and Base Story Definitions']);
    if (towerTbl && towerTbl !== storyTbl) {
      for (const r of readTableRows(reader, towerTbl)) {
        const be = getNumStrict(r, ['Base Elevation', 'BaseElev', 'Elevation']);
        if (be !== null) {
          explicitBaseElev = be * uf.lengthToM;
          break;
        }
      }
    }
  }

  // 2. Read ALL available Joint / Point tables and merge them so NO nodes (including AutoPoints) are missed!
  const pointTables = findAllTables(allTables, [
    ['Point Object Connectivity'],
    ['Point Coordinates'],
    ['Joint Coordinates'],
    ['Objects and Elements - Joints'],
  ]);

  const nodes: NodeDef[] = [];
  const nodeMap = new Map<string, NodeDef>(); // canonical id -> NodeDef
  const nodeAliasMap = new Map<string, NodeDef>(); // any alias (UniqueName, ElmName, ObjName, Story::Label) -> NodeDef

  const registerNodeAlias = (alias: string, node: NodeDef) => {
    if (!alias) return;
    if (!nodeAliasMap.has(alias)) nodeAliasMap.set(alias, node);
    const upper = alias.toUpperCase();
    if (!nodeAliasMap.has(upper)) nodeAliasMap.set(upper, node);
  };

  for (const ptTbl of pointTables) {
    const ptRows = readTableRows(reader, ptTbl);
    for (const r of ptRows) {
      if (isUnitMetaRow(r)) continue;
      const uid = getStr(r, ['UniqueName', 'Unique Name', 'ElmName', 'ObjName', 'Joint', 'Point', 'Name']);
      const elmName = getStr(r, ['ElmName', 'Element', 'ElementName']);
      const objName = getStr(r, ['ObjName', 'Object', 'ObjectName']);
      const label = getStr(r, ['Label', 'Joint', 'Point']);
      const story = getStr(r, ['Story']);

      const xVal = getNumStrict(r, ['X', 'GlobalX', 'Global X', 'XorR', 'CoordX', 'XCoord']);
      const yVal = getNumStrict(r, ['Y', 'GlobalY', 'Global Y', 'CoordY', 'YCoord']);
      const zVal = getNumStrict(r, ['Z', 'GlobalZ', 'Global Z', 'CoordZ', 'ZCoord']);

      const canonicalId = uid || elmName || objName || (story && label ? `${story}-${label}` : label);
      if (!canonicalId) continue;

      // If coordinates are absent in a secondary table, just enrich story/aliases of existing node
      if (xVal === null || yVal === null || zVal === null) {
        const existing = nodeMap.get(canonicalId) || nodeAliasMap.get(canonicalId);
        if (existing) {
          if (story && !existing.story) existing.story = story;
          registerNodeAlias(uid, existing);
          registerNodeAlias(elmName, existing);
          registerNodeAlias(objName, existing);
          if (story && label) {
            registerNodeAlias(`${story}::${label}`, existing);
            registerNodeAlias(`${story}-${label}`, existing);
          }
        }
        continue;
      }

      const x = Number((xVal * uf.lengthToM).toFixed(4));
      const y = Number((yVal * uf.lengthToM).toFixed(4));
      const z = Number((zVal * uf.lengthToM).toFixed(4));

      let node = nodeMap.get(canonicalId);
      if (!node) {
        node = {
          id: canonicalId,
          x,
          y,
          z,
          story: story || '',
          isSupport: false,
        };
        nodes.push(node);
        nodeMap.set(canonicalId, node);
      } else if (story && !node.story) {
        node.story = story;
      }

      registerNodeAlias(canonicalId, node);
      registerNodeAlias(uid, node);
      registerNodeAlias(elmName, node);
      registerNodeAlias(objName, node);
      if (story && label) {
        registerNodeAlias(`${story}::${label}`, node);
        registerNodeAlias(`${story}-${label}`, node);
      }
      // Also allow bare label lookup only if not already claimed (lower priority)
      if (label && !nodeAliasMap.has(label)) {
        registerNodeAlias(label, node);
      }
    }
  }

  // Supplement node story/label from Joint Assignments - Summary if present
  const jointAssignTbl = findTableName(allTables, ['Joint Assignments - Summary', 'Point Assignments - Summary']);
  if (jointAssignTbl) {
    for (const r of readTableRows(reader, jointAssignTbl)) {
      if (isUnitMetaRow(r)) continue;
      const uid = getStr(r, ['UniqueName', 'Unique Name', 'Name']);
      const story = getStr(r, ['Story']);
      const label = getStr(r, ['Label', 'Joint', 'Point']);
      const node = nodeMap.get(uid) || nodeAliasMap.get(uid);
      if (node) {
        if (story && !node.story) node.story = story;
        if (story && label) {
          registerNodeAlias(`${story}::${label}`, node);
          registerNodeAlias(`${story}-${label}`, node);
        }
      }
    }
  }

  // Compute real Z range from nodes to anchor Story elevations accurately (handles basements B1..B5 & non-zero datums!)
  let minNodeZ = Infinity;
  let maxNodeZ = -Infinity;
  for (const n of nodes) {
    if (n.z < minNodeZ) minNodeZ = n.z;
    if (n.z > maxNodeZ) maxNodeZ = n.z;
  }
  const hasRealNodes = nodes.length > 0 && Number.isFinite(minNodeZ);
  const anchorBaseZ = explicitBaseElev !== null ? explicitBaseElev : hasRealNodes ? minNodeZ : 0;

  // Normalize stories (ETABS Story Definitions lists Roof top-down; anchor to baseZ!)
  let stories: StoryDef[] = [];
  if (storiesRaw.length > 0) {
    const hasElevs = storiesRaw.every((s) => !Number.isNaN(s.elevation));
    if (hasElevs) {
      stories = [...storiesRaw].sort((a, b) => a.elevation - b.elevation);
    } else {
      const bottomUp = [...storiesRaw].reverse();
      let accum = anchorBaseZ;
      stories = bottomUp.map((s) => {
        accum += s.height;
        return { ...s, elevation: Number(accum.toFixed(3)) };
      });
    }
  } else if (hasRealNodes) {
    // Derive stories from distinct Z elevations of real nodes (grouped within 0.25m tolerance)
    const distinctZ: number[] = [];
    const sortedZ = Array.from(new Set(nodes.map((n) => Math.round(n.z * 20) / 20))).sort((a, b) => a - b);
    for (const z of sortedZ) {
      if (distinctZ.length === 0 || z - distinctZ[distinctZ.length - 1] > 0.6) {
        distinctZ.push(z);
      }
    }
    if (distinctZ.length > 1) {
      // Skip bottom-most elevation as BASE
      for (let i = 1; i < distinctZ.length; i++) {
        const elev = distinctZ[i];
        const prev = distinctZ[i - 1];
        stories.push({
          name: `${i}F`,
          height: Number(Math.max(elev - prev, 1.0).toFixed(2)),
          elevation: Number(elev.toFixed(2)),
        });
      }
    }
  }

  if (stories.length === 0) {
    // Discover stories from forces/drifts
    const discovered = new Set<string>();
    for (const r of [...driftRows, ...storyForceRows, ...beamForceRows, ...colForceRows, ...genericFrameForceRows]) {
      const s = getStr(r, ['Story']);
      if (s && s.toUpperCase() !== 'BASE') discovered.add(s);
    }
    const list = Array.from(discovered);
    if (list.length === 0) list.push('1F');
    list.sort((a, b) => {
      const score = (s: string) => {
        const u = s.toUpperCase();
        if (u.startsWith('R') || u.includes('ROOF')) return 9999;
        if (u.startsWith('B')) return -parseInt(u.replace(/\D/g, '') || '1', 10);
        const num = parseInt(u.replace(/\D/g, ''), 10);
        return Number.isNaN(num) ? 500 : num;
      };
      return score(a) - score(b);
    });
    let accum = anchorBaseZ;
    stories = list.map((name) => {
      accum += 3.6;
      return { name, height: 3.6, elevation: Number(accum.toFixed(2)) };
    });
  }

  const inferStoryFromZ = (z: number, allowBase = false): string => {
    if (allowBase && Math.abs(z - anchorBaseZ) < 0.2) return 'BASE';
    let best = stories[0].name;
    let bestDiff = Infinity;
    for (const st of stories) {
      const diff = Math.abs(st.elevation - z);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = st.name;
      }
    }
    return best;
  };

  // Fill missing node.story & accurately mark base supports
  for (const n of nodes) {
    if (!n.story) {
      n.story = inferStoryFromZ(n.z, true);
    }
    n.isSupport = n.story.toUpperCase() === 'BASE' || (hasRealNodes && Math.abs(n.z - minNodeZ) < 0.18);
  }

  // 3. Read Section Dimensions Map & Frame Assignments lookup (also recovers Story & Label by UniqueName!)
  const sectionDimMap = new Map<string, { width: number; depth: number; material: string }>();
  const secPropTables = findAllTables(allTables, [
    ['Frame Section Property Definitions - Concrete Rectangular'],
    ['Frame Section Property Definitions - Concrete Circle'],
    ['Frame Section Property Definitions - Steel I/Wide Flange'],
    ['Frame Section Property Definitions - Steel Box'],
    ['Frame Section Property Definitions - Summary'],
    ['Frame Section Properties'],
  ]);
  for (const tbl of secPropTables) {
    for (const r of readTableRows(reader, tbl)) {
      if (isUnitMetaRow(r)) continue;
      const name = getStr(r, ['Name', 'SectionName', 'Section']);
      if (!name) continue;
      const dRaw = getNum(r, ['Depth', 't3', 'Height', 'D', 'Diameter'], 0);
      const wRaw = getNum(r, ['Width', 't2', 'B', 'bf', 'Diameter'], dRaw);
      const mat = getStr(r, ['Material', 'MatProp'], "fc'=350 kgf/cm²");
      if (dRaw > 0 && wRaw > 0) {
        // Section tables in ETABS v23 are frequently in mm or cm even when model length is m
        const toMeters = (val: number) => {
          if (val > 120) return val / 1000;
          if (val > 6) return val / 100;
          return val;
        };
        sectionDimMap.set(name, {
          width: Number(Math.max(0.18, toMeters(wRaw)).toFixed(3)),
          depth: Number(Math.max(0.2, toMeters(dRaw)).toFixed(3)),
          material: mat,
        });
      }
    }
  }

  const frameSectionLookup = new Map<string, string>();
  const frameMetaByUid = new Map<string, { story?: string; label?: string; section?: string }>();
  const secAssignTables = findAllTables(allTables, [
    ['Frame Assignments - Section Properties'],
    ['Frame Section Assignments'],
    ['Frame Assignments - Summary'],
  ]);
  for (const tbl of secAssignTables) {
    for (const r of readTableRows(reader, tbl)) {
      if (isUnitMetaRow(r)) continue;
      const uid = getStr(r, ['UniqueName', 'Unique Name', 'Name']);
      const story = getStr(r, ['Story']);
      const label = getStr(r, ['Label', 'Frame', 'Beam', 'Column', 'Brace']);
      const sec = getStr(r, ['Section Property', 'AnalSect', 'DesignSect', 'Section', 'SectionName', 'AutoSelect']);
      if (uid) {
        const cur = frameMetaByUid.get(uid) || {};
        if (story && !cur.story) cur.story = story;
        if (label && !cur.label) cur.label = label;
        if (sec && !cur.section) cur.section = sec;
        frameMetaByUid.set(uid, cur);
      }
      if (!sec) continue;
      if (uid) frameSectionLookup.set(uid, sec);
      if (story && label) frameSectionLookup.set(`${story}-${label}`, sec);
    }
  }

  // 4. Read ALL Frame Connectivity tables (Beams, Columns, Braces, Frames, Objects and Elements - Frames)
  const frames: FrameDef[] = [];
  const frameById = new Map<string, FrameDef>();
  const frameKeyAlias = new Map<string, string>();
  const seenEdgeKey = new Set<string>();

  let skippedMissingNode = 0;
  let skippedZeroLength = 0;

  const resolveNode = (ptId: string, storyHint: string): NodeDef | undefined => {
    if (!ptId) return undefined;
    return (
      nodeMap.get(ptId) ||
      (storyHint ? nodeAliasMap.get(`${storyHint}::${ptId}`) : undefined) ||
      (storyHint ? nodeAliasMap.get(`${storyHint}-${ptId}`) : undefined) ||
      nodeAliasMap.get(ptId) ||
      nodeAliasMap.get(ptId.toUpperCase())
    );
  };

  const registerFrameFromConn = (rows: RawRow[], forcedType?: MemberType, isObjElemTable = false) => {
    for (const r of rows) {
      if (isUnitMetaRow(r)) continue;

      const uid = getStr(r, ['UniqueName', 'Unique Name', 'ElmName', 'ObjName', 'Name']);
      const meta = uid ? frameMetaByUid.get(uid) : undefined;
      const rawStory = getStr(r, ['Story']) || meta?.story || '';
      const rawLabel =
        getStr(r, ['Label', 'BeamBay', 'ColumnBay', 'BraceBay', 'Beam', 'Column', 'Brace', 'Frame', 'ObjName']) ||
        meta?.label ||
        uid;

      const ptI = getStr(r, [
        'UniquePtI',
        'Unique Pt I',
        'PointI',
        'Point I',
        'Point 1',
        'UniquePt1',
        'PtI',
        'Pt I',
        'JointI',
        'Joint I',
        'ElmJtI',
        'ObjJtI',
        'EndI',
        'End I',
        'NodeI',
        'INode',
      ]);
      const ptJ = getStr(r, [
        'UniquePtJ',
        'Unique Pt J',
        'PointJ',
        'Point J',
        'Point 2',
        'UniquePt2',
        'PtJ',
        'Pt J',
        'JointJ',
        'Joint J',
        'ElmJtJ',
        'ObjJtJ',
        'EndJ',
        'End J',
        'NodeJ',
        'JNode',
      ]);

      const nI = resolveNode(ptI, rawStory);
      const nJ = resolveNode(ptJ, rawStory);
      if (!nI || !nJ) {
        skippedMissingNode++;
        continue;
      }

      const dx = nJ.x - nI.x;
      const dy = nJ.y - nI.y;
      const dz = nJ.z - nI.z;
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.05) {
        skippedZeroLength++;
        continue;
      }

      // Deduplicate identical physical edges across overlapping tables (e.g. Beam Conn + Objects & Elements - Frames)
      const edgeA = nI.id < nJ.id ? `${nI.id}__${nJ.id}` : `${nJ.id}__${nI.id}`;
      if (isObjElemTable && seenEdgeKey.has(edgeA)) {
        // Still attach aliases if uid wasn't indexed
        continue;
      }

      const topZ = Math.max(nI.z, nJ.z);
      const story = rawStory || inferStoryFromZ(topZ, false);

      // Unique ID never collides across stories even if Label repeats
      let id = uid && !frameById.has(uid) ? uid : `${story}-${rawLabel}-${nI.id}-${nJ.id}`;
      if (frameById.has(id)) {
        // Already registered this exact frame
        continue;
      }

      const horiz = Math.hypot(dx, dy);
      let mtype: MemberType;
      if (forcedType) {
        mtype = forcedType;
      } else {
        const objTypeStr = getStr(r, ['ObjType', 'ObjectType', 'Type', 'DesignType']).toLowerCase();
        if (objTypeStr.includes('col')) mtype = 'column';
        else if (objTypeStr.includes('beam') || objTypeStr.includes('girder')) mtype = 'beam';
        else if (objTypeStr.includes('brace')) mtype = 'brace';
        else mtype = Math.abs(dz) > horiz * 1.8 ? 'column' : Math.abs(dz) < horiz * 0.2 ? 'beam' : 'brace';
      }

      const label = rawLabel ? (rawLabel.startsWith(`${story}-`) ? rawLabel : `${story}-${rawLabel}`) : `${story}-${id}`;
      const secName =
        frameSectionLookup.get(uid) ||
        frameSectionLookup.get(label) ||
        meta?.section ||
        getStr(r, ['Section', 'Section Property', 'AnalSect', 'DesignSect'], mtype === 'column' ? 'C70x70' : 'G45x75');
      const secDim = sectionDimMap.get(secName);

      // Parse RC section label fallback like C80x80, G45x75, B40X70, W18X50
      let width = secDim?.width ?? (mtype === 'column' ? 0.65 : mtype === 'beam' ? 0.4 : 0.3);
      let depth = secDim?.depth ?? (mtype === 'column' ? 0.65 : mtype === 'beam' ? 0.7 : 0.3);
      if (!secDim) {
        const m = secName.match(/(\d{2,3})\s*[xX*]\s*(\d{2,3})/);
        if (m) {
          const v1 = Number(m[1]);
          const v2 = Number(m[2]);
          width = v1 > 120 ? v1 / 1000 : v1 / 100;
          depth = v2 > 120 ? v2 / 1000 : v2 / 100;
        }
      }

      const fr: FrameDef = {
        id,
        label,
        type: mtype,
        story,
        nodeI: nI.id,
        nodeJ: nJ.id,
        section: secName,
        material: secDim?.material || "fc'=350 kgf/cm²",
        width: Number(Math.max(0.18, width).toFixed(3)),
        depth: Number(Math.max(0.2, depth).toFixed(3)),
        length: Number(len.toFixed(3)),
      };
      frames.push(fr);
      frameById.set(id, fr);
      seenEdgeKey.add(edgeA);
      frameKeyAlias.set(id, id);
      frameKeyAlias.set(label, id);
      if (uid) frameKeyAlias.set(uid, id);
      const objName = getStr(r, ['ObjName']);
      if (objName) {
        frameKeyAlias.set(objName, id);
        frameKeyAlias.set(`${story}-${objName}`, id);
      }
    }
  };

  registerFrameFromConn(readTableRows(reader, findTableName(allTables, ['Beam Object Connectivity'])), 'beam');
  registerFrameFromConn(readTableRows(reader, findTableName(allTables, ['Column Object Connectivity'])), 'column');
  registerFrameFromConn(readTableRows(reader, findTableName(allTables, ['Brace Object Connectivity'])), 'brace');
  registerFrameFromConn(readTableRows(reader, findTableName(allTables, ['Frame Object Connectivity'])));
  // Also merge Objects and Elements - Frames (catches frames when Connectivity tables were skipped or partial!)
  registerFrameFromConn(
    readTableRows(reader, findTableName(allTables, ['Objects and Elements - Frames'])),
    undefined,
    true
  );

  // 4B. Read Shear Walls / Core Walls (Wall Object Connectivity / Area Object Connectivity / Objects and Elements - Areas)
  const walls: WallDef[] = [];
  const seenWallId = new Set<string>();
  const wallTables: Array<{ name: string | null; forceWall: boolean }> = [
    { name: findTableName(allTables, ['Wall Object Connectivity']), forceWall: true },
    { name: findTableName(allTables, ['Area Object Connectivity']), forceWall: false },
    { name: findTableName(allTables, ['Objects and Elements - Areas']), forceWall: false },
  ];

  for (const wt of wallTables) {
    if (!wt.name) continue;
    const rows = readTableRows(reader, wt.name);
    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      if (isUnitMetaRow(r)) continue;
      const uid = getStr(r, ['UniqueName', 'Unique Name', 'ElmName', 'ObjName', 'Name']) || `W_${idx}`;
      if (seenWallId.has(uid)) continue;

      const rawStory = getStr(r, ['Story']);
      const ptKeys = [
        ['UniquePt1', 'Unique Pt 1', 'Point1', 'Point 1', 'Joint1', 'Joint 1', 'ElmJt1', 'ObjJt1', 'Pt1'],
        ['UniquePt2', 'Unique Pt 2', 'Point2', 'Point 2', 'Joint2', 'Joint 2', 'ElmJt2', 'ObjJt2', 'Pt2'],
        ['UniquePt3', 'Unique Pt 3', 'Point3', 'Point 3', 'Joint3', 'Joint 3', 'ElmJt3', 'ObjJt3', 'Pt3'],
        ['UniquePt4', 'Unique Pt 4', 'Point4', 'Point 4', 'Joint4', 'Joint 4', 'ElmJt4', 'ObjJt4', 'Pt4'],
      ];

      const cornerNodes: NodeDef[] = [];
      for (const aliases of ptKeys) {
        const pid = getStr(r, aliases);
        if (!pid) continue;
        const n = resolveNode(pid, rawStory);
        if (n) cornerNodes.push(n);
      }
      if (cornerNodes.length < 3) continue;

      // For generic Area tables, filter to vertical wall panels only (dz > 0.5m) so floor meshes don't double-draw slabs
      const zs = cornerNodes.map((n) => n.z);
      const dz = Math.max(...zs) - Math.min(...zs);
      if (!wt.forceWall) {
        const objType = getStr(r, ['ObjType', 'AreaType', 'DesignType']).toLowerCase();
        const isWallType = objType.includes('wall') || dz > 0.5;
        if (!isWallType || dz < 0.35) continue;
      }

      const story = rawStory || inferStoryFromZ(Math.max(...zs), false);
      const label = getStr(r, ['Label', 'WallBay', 'ObjName'], uid);
      walls.push({
        id: uid,
        label: `${story}-${label}`,
        story,
        nodeIds: cornerNodes.map((n) => n.id),
        thickness: 0.25,
      });
      seenWallId.add(uid);
    }
  }

  // 5. Synthetic 3D Frame Builder ONLY if zero real frames AND zero walls were built from connectivity tables
  const allTaggedForceRows: Array<{ row: RawRow; forcedType?: MemberType }> = [
    ...beamForceRows.map((row) => ({ row, forcedType: 'beam' as MemberType })),
    ...colForceRows.map((row) => ({ row, forcedType: 'column' as MemberType })),
    ...braceForceRows.map((row) => ({ row, forcedType: 'brace' as MemberType })),
    ...genericFrameForceRows.map((row) => ({ row })),
  ];

  let usedSyntheticGeometry = false;

  if (frames.length === 0 && walls.length === 0 && allTaggedForceRows.length > 0) {
    usedSyntheticGeometry = true;
    warnings.push(
      '未偵測到可配對的節點與桿件幾何表，已改由內力表自動建立等效 3D 框架（若要顯示原始 ETABS 3D 幾何，請在 ETABS 匯出時同時勾選 Point / Beam / Column / Wall Object Connectivity）。'
    );

    const discoveredFrames = new Map<
      string,
      { id: string; label: string; story: string; type: MemberType; maxSta: number }
    >();

    for (const { row, forcedType } of allTaggedForceRows) {
      const story = getStr(row, ['Story'], stories[0].name);
      const uid = getStr(row, ['Unique Name', 'UniqueName']);
      const rawLabel = getStr(row, ['Beam', 'Column', 'Brace', 'Frame', 'Label'], uid);
      if (!rawLabel && !uid) continue;
      const key = uid || `${story}-${rawLabel}`;
      const sta = getNum(row, ['Station', 'ObjSta'], 0) * uf.lengthToM;
      const inferredType: MemberType =
        forcedType ||
        (rawLabel.toUpperCase().startsWith('C')
          ? 'column'
          : rawLabel.toUpperCase().startsWith('BR')
            ? 'brace'
            : 'beam');

      const existing = discoveredFrames.get(key);
      if (!existing) {
        discoveredFrames.set(key, {
          id: key,
          label: `${story}-${rawLabel || uid}`,
          story,
          type: inferredType,
          maxSta: sta,
        });
      } else if (sta > existing.maxSta) {
        existing.maxSta = sta;
      }
    }

    const perStoryIdx = new Map<string, { beam: number; col: number; brace: number }>();
    const addSynthNode = (id: string, x: number, y: number, z: number, story: string, isSupport = false) => {
      if (!nodeMap.has(id)) {
        const n: NodeDef = { id, x, y, z, story, isSupport };
        nodes.push(n);
        nodeMap.set(id, n);
      }
      return id;
    };

    for (const df of discoveredFrames.values()) {
      const counter = perStoryIdx.get(df.story) || { beam: 0, col: 0, brace: 0 };
      const stObj = stories.find((s) => s.name === df.story) || stories[0];
      const topZ = stObj.elevation;
      const botZ = Number((topZ - stObj.height).toFixed(2));
      const secName =
        frameSectionLookup.get(df.id) ||
        frameSectionLookup.get(df.label) ||
        (df.type === 'column' ? 'C75x75' : 'G45x75');

      let nodeI = '';
      let nodeJ = '';
      let len = df.maxSta > 0.5 ? df.maxSta : df.type === 'column' ? stObj.height : 7.0;

      if (df.type === 'column') {
        const idx = counter.col++;
        const gx = (idx % 5) * 7.0;
        const gy = Math.floor(idx / 5) * 7.0;
        nodeI = addSynthNode(`SC_B_${df.story}_${idx}`, gx, gy, botZ, botZ <= anchorBaseZ + 0.1 ? 'BASE' : df.story, botZ <= anchorBaseZ + 0.1);
        nodeJ = addSynthNode(`SC_T_${df.story}_${idx}`, gx, gy, topZ, df.story, false);
        len = Math.max(topZ - botZ, 2.5);
      } else {
        const idx = counter.beam++;
        const rowIdx = Math.floor(idx / 4);
        const colIdx = idx % 4;
        const x1 = colIdx * 7.0;
        const y1 = rowIdx * 7.0;
        const x2 = x1 + Math.min(Math.max(len, 4.0), 10.0);
        nodeI = addSynthNode(`SB_I_${df.story}_${idx}`, x1, y1, topZ, df.story, false);
        nodeJ = addSynthNode(`SB_J_${df.story}_${idx}`, x2, y1, topZ, df.story, false);
      }
      perStoryIdx.set(df.story, counter);

      const fr: FrameDef = {
        id: df.id,
        label: df.label,
        type: df.type,
        story: df.story,
        nodeI,
        nodeJ,
        section: secName,
        material: "fc'=350 kgf/cm²",
        width: df.type === 'column' ? 0.7 : 0.45,
        depth: df.type === 'column' ? 0.7 : 0.75,
        length: Number(len.toFixed(3)),
      };
      frames.push(fr);
      frameById.set(fr.id, fr);
      frameKeyAlias.set(fr.id, fr.id);
      frameKeyAlias.set(fr.label, fr.id);
    }
  }

  // Ensure at least a minimal grid exists if only Story Drifts/Forces were exported
  if (frames.length === 0 && walls.length === 0) {
    usedSyntheticGeometry = true;
    const xs = [0, 7.5, 15];
    const ys = [0, 7.5];
    for (let lvl = 0; lvl <= stories.length; lvl++) {
      const z = lvl === 0 ? anchorBaseZ : stories[lvl - 1].elevation;
      const stName = lvl === 0 ? 'BASE' : stories[lvl - 1].name;
      for (let iy = 0; iy < ys.length; iy++) {
        for (let ix = 0; ix < xs.length; ix++) {
          const nid = `G_${lvl}_${ix}_${iy}`;
          const n: NodeDef = { id: nid, x: xs[ix], y: ys[iy], z, story: stName, isSupport: lvl === 0 };
          nodes.push(n);
          nodeMap.set(nid, n);
        }
      }
    }
    let cid = 1;
    let bid = 1;
    for (let lvl = 1; lvl <= stories.length; lvl++) {
      const st = stories[lvl - 1];
      for (let iy = 0; iy < ys.length; iy++) {
        for (let ix = 0; ix < xs.length; ix++) {
          const fr: FrameDef = {
            id: `C${cid++}`,
            label: `${st.name}-C${cid - 1}`,
            type: 'column',
            story: st.name,
            nodeI: `G_${lvl - 1}_${ix}_${iy}`,
            nodeJ: `G_${lvl}_${ix}_${iy}`,
            section: 'C75x75',
            material: "fc'=350 kgf/cm²",
            width: 0.75,
            depth: 0.75,
            length: st.height,
          };
          frames.push(fr);
          frameById.set(fr.id, fr);
        }
        for (let ix = 0; ix < xs.length - 1; ix++) {
          const fr: FrameDef = {
            id: `B${bid++}`,
            label: `${st.name}-B${bid - 1}`,
            type: 'beam',
            story: st.name,
            nodeI: `G_${lvl}_${ix}_${iy}`,
            nodeJ: `G_${lvl}_${ix + 1}_${iy}`,
            section: 'G45x75',
            material: "fc'=350 kgf/cm²",
            width: 0.45,
            depth: 0.75,
            length: 7.5,
          };
          frames.push(fr);
          frameById.set(fr.id, fr);
        }
      }
    }
  }

  // 6. Gather Active Load Cases
  const allCasesSet = new Set<string>();
  const collectCase = (rows: RawRow[]) => {
    for (const r of rows) {
      const c = getStr(r, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case', 'LoadCase']);
      if (c) allCasesSet.add(c);
    }
  };
  collectCase(beamForceRows);
  collectCase(colForceRows);
  collectCase(braceForceRows);
  collectCase(genericFrameForceRows);
  collectCase(driftRows);
  collectCase(storyForceRows);
  collectCase(jointDispRows);

  const chosenCaseNames =
    selectedCases && selectedCases.length > 0
      ? selectedCases.filter((c) => allCasesSet.has(c))
      : Array.from(allCasesSet).slice(0, 20);

  if (chosenCaseNames.length === 0) {
    chosenCaseNames.push('ACCDB_GEOMETRY');
  }
  const chosenSet = new Set(chosenCaseNames);

  // 7. Group Forces, Drifts, Shears, Displacements by Load Case
  const forcesByCaseAndFrame = new Map<string, Map<string, ForceStation[]>>();
  for (const { row } of allTaggedForceRows) {
    const cname = getStr(row, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case', 'LoadCase']);
    if (!cname || !chosenSet.has(cname)) continue;
    const story = getStr(row, ['Story']);
    const uid = getStr(row, ['Unique Name', 'UniqueName']);
    const rawLabel = getStr(row, ['Beam', 'Column', 'Brace', 'Frame', 'Label']);
    const fid =
      frameKeyAlias.get(uid) ||
      frameKeyAlias.get(`${story}-${rawLabel}`) ||
      frameKeyAlias.get(rawLabel);
    if (!fid) continue;

    const fr = frameById.get(fid);
    if (!fr) continue;

    const dist = getNum(row, ['Station', 'ObjSta'], 0) * uf.lengthToM;
    const p = getNum(row, ['P'], 0) * uf.forceToKn;
    const v2 = getNum(row, ['V2'], 0) * uf.forceToKn;
    const m3 = getNum(row, ['M3'], 0) * uf.momentToKnm;

    let caseMap = forcesByCaseAndFrame.get(cname);
    if (!caseMap) {
      caseMap = new Map();
      forcesByCaseAndFrame.set(cname, caseMap);
    }
    let list = caseMap.get(fid);
    if (!list) {
      list = [];
      caseMap.set(fid, list);
    }
    list.push({
      ratio: Number(Math.min(1, Math.max(0, dist / Math.max(fr.length, 0.01))).toFixed(3)),
      dist: Number(dist.toFixed(2)),
      p: Number(p.toFixed(1)),
      v2: Number(v2.toFixed(1)),
      m3: Number(m3.toFixed(1)),
    });
  }

  // Drifts map: case -> story -> { dx, dy }
  const driftsByCase = new Map<string, Map<string, { dx: number; dy: number }>>();
  for (const r of driftRows) {
    const cname = getStr(r, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case']);
    if (!cname || !chosenSet.has(cname)) continue;
    const story = getStr(r, ['Story']);
    const dir = getStr(r, ['Direction', 'Dir']).toUpperCase();
    const val = Math.abs(getNum(r, ['Drift', 'Max Drift', 'Ratio'], 0));
    let cm = driftsByCase.get(cname);
    if (!cm) {
      cm = new Map();
      driftsByCase.set(cname, cm);
    }
    const cur = cm.get(story) || { dx: 0, dy: 0 };
    if (dir.includes('Y')) cur.dy = Math.max(cur.dy, val);
    else cur.dx = Math.max(cur.dx, val);
    cm.set(story, cur);
  }

  // Story Forces map
  const shearByCase = new Map<string, Map<string, { vx: number; vy: number; mx: number; my: number }>>();
  for (const r of storyForceRows) {
    const cname = getStr(r, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case']);
    if (!cname || !chosenSet.has(cname)) continue;
    const story = getStr(r, ['Story']);
    const vx = Math.abs(getNum(r, ['VX', 'Vx', 'FX'], 0)) * uf.forceToKn;
    const vy = Math.abs(getNum(r, ['VY', 'Vy', 'FY'], 0)) * uf.forceToKn;
    const mx = Math.abs(getNum(r, ['MY', 'My', 'OMX'], 0)) * uf.momentToKnm;
    const my = Math.abs(getNum(r, ['MX', 'Mx', 'OMY'], 0)) * uf.momentToKnm;
    let cm = shearByCase.get(cname);
    if (!cm) {
      cm = new Map();
      shearByCase.set(cname, cm);
    }
    const cur = cm.get(story) || { vx: 0, vy: 0, mx: 0, my: 0 };
    cur.vx = Math.max(cur.vx, vx);
    cur.vy = Math.max(cur.vy, vy);
    cur.mx = Math.max(cur.mx, mx);
    cur.my = Math.max(cur.my, my);
    cm.set(story, cur);
  }

  // Base Reactions fallback map
  const baseReactByCase = new Map<string, { fx: number; fy: number }>();
  for (const r of baseReactRows) {
    const cname = getStr(r, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case']);
    if (!cname || !chosenSet.has(cname)) continue;
    const fx = Math.abs(getNum(r, ['FX', 'Fx'], 0)) * uf.forceToKn;
    const fy = Math.abs(getNum(r, ['FY', 'Fy'], 0)) * uf.forceToKn;
    const cur = baseReactByCase.get(cname) || { fx: 0, fy: 0 };
    cur.fx = Math.max(cur.fx, fx);
    cur.fy = Math.max(cur.fy, fy);
    baseReactByCase.set(cname, cur);
  }

  // Joint Displacements map
  const dispByCase = new Map<string, Record<string, NodeDisplacement>>();
  for (const r of jointDispRows) {
    const cname = getStr(r, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case']);
    if (!cname || !chosenSet.has(cname)) continue;
    const story = getStr(r, ['Story']);
    const uid = getStr(r, ['Unique Name', 'UniqueName', 'Joint', 'Label']);
    const node = resolveNode(uid, story);
    const targetId = node ? node.id : uid;
    if (!targetId) continue;
    const ux = getNum(r, ['Ux', 'UX', 'U1'], 0) * uf.dispToMm;
    const uy = getNum(r, ['Uy', 'UY', 'U2'], 0) * uf.dispToMm;
    const uz = getNum(r, ['Uz', 'UZ', 'U3'], 0) * uf.dispToMm;
    let cm = dispByCase.get(cname);
    if (!cm) {
      cm = {};
      dispByCase.set(cname, cm);
    }
    const prev = cm[targetId];
    if (!prev || Math.hypot(ux, uy, uz) > Math.hypot(prev.ux, prev.uy, prev.uz)) {
      cm[targetId] = {
        ux: Number(ux.toFixed(2)),
        uy: Number(uy.toFixed(2)),
        uz: Number(uz.toFixed(2)),
      };
    }
  }

  // 8. Build CaseResults for every chosen load case
  const loadCases: LoadCaseDef[] = [];
  const resultsByCase: Record<string, CaseResults> = {};

  for (const cname of chosenCaseNames) {
    loadCases.push({
      id: cname,
      name: cname,
      category: inferLoadCaseCategory(cname),
      description: `由 ETABS Access 資料庫 (${fileName}) 匯入`,
    });

    const cDrifts = driftsByCase.get(cname);
    const cShears = shearByCase.get(cname);
    const cBase = baseReactByCase.get(cname);
    const cDisps = dispByCase.get(cname) || {};
    const cForces = forcesByCaseAndFrame.get(cname);

    let accumDispX = 0;
    let accumDispY = 0;
    const storyResponses: StoryResponse[] = stories.map((st, idx) => {
      const dr = cDrifts?.get(st.name) || { dx: 0, dy: 0 };
      const sh = cShears?.get(st.name);
      const ratioH = (stories.length - idx) / Math.max(stories.length, 1);
      const vx = sh ? sh.vx : (cBase?.fx ?? 0) * ratioH;
      const vy = sh ? sh.vy : (cBase?.fy ?? 0) * ratioH;
      const otmX = sh && sh.mx > 0 ? sh.mx : vx * Math.max(st.elevation - anchorBaseZ, 3) * 0.55;
      const otmY = sh && sh.my > 0 ? sh.my : vy * Math.max(st.elevation - anchorBaseZ, 3) * 0.55;

      let maxDx = 0;
      let maxDy = 0;
      for (const n of nodes) {
        if (n.story === st.name && cDisps[n.id]) {
          maxDx = Math.max(maxDx, Math.abs(cDisps[n.id].ux));
          maxDy = Math.max(maxDy, Math.abs(cDisps[n.id].uy));
        }
      }
      accumDispX += dr.dx * st.height * 1000;
      accumDispY += dr.dy * st.height * 1000;
      if (maxDx === 0 && accumDispX > 0) maxDx = accumDispX;
      if (maxDy === 0 && accumDispY > 0) maxDy = accumDispY;

      return {
        story: st.name,
        elevation: st.elevation,
        driftX: Number(dr.dx.toFixed(5)),
        driftY: Number(dr.dy.toFixed(5)),
        shearX: Number(vx.toFixed(1)),
        shearY: Number(vy.toFixed(1)),
        overturningX: Number(otmX.toFixed(0)),
        overturningY: Number(otmY.toFixed(0)),
        maxDispX: Number(maxDx.toFixed(2)),
        maxDispY: Number(maxDy.toFixed(2)),
      };
    });

    const nodeDisplacements: Record<string, NodeDisplacement> = { ...cDisps };
    if (Object.keys(nodeDisplacements).length === 0) {
      const stDispLookup = new Map<string, { dx: number; dy: number }>();
      storyResponses.forEach((sr) => stDispLookup.set(sr.story, { dx: sr.maxDispX, dy: sr.maxDispY }));
      for (const n of nodes) {
        if (n.isSupport) {
          nodeDisplacements[n.id] = { ux: 0, uy: 0, uz: 0 };
        } else {
          const sd = stDispLookup.get(n.story) || { dx: 0, dy: 0 };
          nodeDisplacements[n.id] = { ux: sd.dx, uy: sd.dy, uz: 0 };
        }
      }
    }

    const frameForces: Record<string, FrameForceResult> = {};
    for (const fr of frames) {
      const rawStations = cForces?.get(fr.id) || [];
      const staMap = new Map<number, ForceStation>();
      for (const st of rawStations) {
        const key = Math.round(st.dist * 20) / 20;
        const prev = staMap.get(key);
        if (!prev || Math.abs(st.m3) + Math.abs(st.v2) * 0.5 > Math.abs(prev.m3) + Math.abs(prev.v2) * 0.5) {
          staMap.set(key, st);
        }
      }
      const stations = Array.from(staMap.values()).sort((a, b) => a.dist - b.dist);

      let maxP = 0;
      let maxV2 = 0;
      let maxM3 = 0;
      for (const st of stations) {
        if (Math.abs(st.p) > Math.abs(maxP)) maxP = st.p;
        if (Math.abs(st.v2) > Math.abs(maxV2)) maxV2 = st.v2;
        if (Math.abs(st.m3) > Math.abs(maxM3)) maxM3 = st.m3;
      }

      const finalStations: ForceStation[] =
        stations.length >= 2
          ? stations.slice(0, 11)
          : [
              { ratio: 0, dist: 0, p: maxP, v2: maxV2, m3: maxM3 },
              {
                ratio: 0.5,
                dist: Number((fr.length / 2).toFixed(2)),
                p: maxP,
                v2: 0,
                m3: Number((maxM3 * 0.5).toFixed(1)),
              },
              { ratio: 1, dist: fr.length, p: maxP, v2: -maxV2, m3: -maxM3 },
            ];

      const bCm = Math.max(fr.width * 100, 30);
      const hCm = Math.max(fr.depth * 100, 45);
      const approxCapP = bCm * hCm * 1.45;
      const approxCapM = bCm * hCm * hCm * 0.0042;
      const approxCapV = bCm * hCm * 0.22;
      const pmmRatio = Number(Math.min(1.6, Math.abs(maxP) / approxCapP + Math.abs(maxM3) / approxCapM).toFixed(3));
      const shearRatio = Number(Math.min(1.6, Math.abs(maxV2) / approxCapV).toFixed(3));

      frameForces[fr.id] = {
        frameId: fr.id,
        maxP: Number(maxP.toFixed(1)),
        maxV2: Number(maxV2.toFixed(1)),
        maxM3: Number(maxM3.toFixed(1)),
        dcRatio: Number(Math.max(pmmRatio, shearRatio).toFixed(3)),
        pmmRatio,
        shearRatio,
        governingNote: '由 ETABS .accdb 內力匯入（可於 CAD 配筋圖依台灣規範精算）',
        stations: finalStations,
      };
    }

    resultsByCase[cname] = {
      caseId: cname,
      baseShearX: Number((storyResponses[0]?.shearX ?? cBase?.fx ?? 0).toFixed(1)),
      baseShearY: Number((storyResponses[0]?.shearY ?? cBase?.fy ?? 0).toFixed(1)),
      maxRoofDispX: Number((storyResponses[storyResponses.length - 1]?.maxDispX ?? 0).toFixed(2)),
      maxRoofDispY: Number((storyResponses[storyResponses.length - 1]?.maxDispY ?? 0).toFixed(2)),
      maxDriftX: Number(Math.max(...storyResponses.map((s) => s.driftX), 0).toFixed(5)),
      maxDriftY: Number(Math.max(...storyResponses.map((s) => s.driftY), 0).toFixed(5)),
      nodeDisplacements,
      storyResponses,
      frameForces,
    };
  }

  // 9. Parse Modal Participating Mass Ratios
  const modalData: ModalMode[] = [];
  for (let i = 0; i < Math.min(modalRows.length, 15); i++) {
    const r = modalRows[i];
    const mode = Math.round(getNum(r, ['Mode', 'StepNumber'], i + 1));
    const period = getNum(r, ['Period'], 0);
    if (period <= 0) continue;
    const toPct = (v: number) => Number((v <= 1.001 ? v * 100 : v).toFixed(2));
    const ux = toPct(getNum(r, ['UX', 'Ux'], 0));
    const uy = toPct(getNum(r, ['UY', 'Uy'], 0));
    const rz = toPct(getNum(r, ['RZ', 'Rz'], 0));
    const sumUx = toPct(getNum(r, ['SumUX', 'Sum UX'], ux));
    const sumUy = toPct(getNum(r, ['SumUY', 'Sum UY'], uy));
    const sumRz = toPct(getNum(r, ['SumRZ', 'Sum RZ'], rz));
    const dom: ModalMode['dominantDirection'] =
      ux >= uy && ux >= rz ? 'X 平動' : uy >= rz ? 'Y 平動' : 'Z 扭轉';

    modalData.push({
      mode,
      period: Number(period.toFixed(3)),
      frequency: Number((1 / period).toFixed(3)),
      ux,
      uy,
      rz,
      sumUx,
      sumUy,
      sumRz,
      dominantDirection: dom,
    });
  }

  // Compute final geometry diagnostics
  let xMin = Infinity,
    xMax = -Infinity,
    yMin = Infinity,
    yMax = -Infinity,
    zMin = Infinity,
    zMax = -Infinity;
  for (const n of nodes) {
    if (n.x < xMin) xMin = n.x;
    if (n.x > xMax) xMax = n.x;
    if (n.y < yMin) yMin = n.y;
    if (n.y > yMax) yMax = n.y;
    if (n.z < zMin) zMin = n.z;
    if (n.z > zMax) zMax = n.z;
  }
  const xSpanM = Number.isFinite(xMax - xMin) ? Number((xMax - xMin).toFixed(2)) : 0;
  const ySpanM = Number.isFinite(yMax - yMin) ? Number((yMax - yMin).toFixed(2)) : 0;
  const zMinM = Number.isFinite(zMin) ? Number(zMin.toFixed(2)) : 0;
  const zMaxM = Number.isFinite(zMax) ? Number(zMax.toFixed(2)) : 0;

  if (skippedMissingNode > 0) {
    warnings.push(
      `有 ${skippedMissingNode} 筆桿件連接資料因找不到對應節點座標而被略過（請確認 ETABS 已完整匯出 Point Object Connectivity 或 Objects and Elements - Joints）。`
    );
  }
  if (xSpanM > 500 || ySpanM > 500 || zMaxM - zMinM > 500) {
    warnings.push(
      `偵測到建物總尺寸達 ${xSpanM}m × ${ySpanM}m × ${(zMaxM - zMinM).toFixed(1)}m，若偏大 100 或 1000 倍，請切換單位系統為 cm 或 mm！`
    );
  }

  const beamCount = frames.filter((f) => f.type === 'beam').length;
  const columnCount = frames.filter((f) => f.type === 'column').length;
  const braceCount = frames.filter((f) => f.type === 'brace').length;

  const model: StructuralModel = {
    metadata: {
      id: `accdb-${Date.now()}`,
      name: fileName.replace(/\.(accdb|mdb)$/i, ''),
      description: `由 ETABS Access 資料庫匯入（${stories.length} 層 · ${beamCount} 梁 · ${columnCount} 柱${
        walls.length > 0 ? ` · ${walls.length} 牆` : ''
      } · 原始單位 ${uf.label}）`,
      units: {
        force: 'kN',
        length: 'm',
        moment: 'kN·m',
        displacement: 'mm',
      },
      designCode: '台灣建築物混凝土結構設計規範 (112年)',
      source: 'accdb',
      timestamp: new Date().toLocaleString('zh-TW'),
      etabsVersion: 'ETABS Access Export (.accdb)',
    },
    stories,
    nodes,
    frames,
    walls: walls.length > 0 ? walls : undefined,
    loadCases,
    resultsByCase,
    modalData,
  };

  return {
    model,
    diagnostics: {
      usedSyntheticGeometry,
      nodeCount: nodes.length,
      beamCount,
      columnCount,
      braceCount,
      wallCount: walls.length,
      skippedMissingNode,
      skippedZeroLength,
      zMinM,
      zMaxM,
      xSpanM,
      ySpanM,
      warnings,
    },
  };
}
