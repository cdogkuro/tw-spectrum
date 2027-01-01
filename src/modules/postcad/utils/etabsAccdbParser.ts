import { Buffer } from 'buffer';
import MDBReader from 'mdb-reader';
import {
  CaseResults,
  EtabsBeamDesignRecord,
  EtabsColumnDesignRecord,
  EtabsGridLineDef,
  ForceStation,
  FrameDef,
  FrameForceResult,
  LoadCaseCategory,
  LoadCaseDef,
  MemberType,
  MidasMaterialSummary,
  ModalMode,
  NodeDef,
  NodeDisplacement,
  StoryDef,
  StoryResponse,
  StructuralModel,
  WallDef,
} from '../types/structural';
import { normalizeModelColumnStories, stripStoryPrefixFromLabel } from './storyConvention';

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
  /** Recommended cases to pre-select (all non-modal cases, prioritizing design combinations) */
  recommendedCases: string[];
  hasExactGeometry: boolean;
  hasAnyForces: boolean;
  hasWalls: boolean;
  hasConcreteDesign: boolean;
  etabsVersionHint?: string;
  designCodeHint?: string;
  materialSummaryHint?: string;
}

export interface AccdbParseDiagnostics {
  usedSyntheticGeometry: boolean;
  nodeCount: number;
  beamCount: number;
  columnCount: number;
  braceCount: number;
  wallCount: number;
  gridLineCount: number;
  restraintCount: number;
  etabsDesignBeamCount: number;
  etabsDesignColumnCount: number;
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
): { unit: EtabsUnitSystem; note: string; version?: string; concCode?: string } {
  let version: string | undefined;
  let concCode: string | undefined;

  const progTbl = findTableName(tableNames, ['Program Control', 'Active Units', 'Database Units']);
  const rows = readTableRows(reader, progTbl);
  for (const r of rows) {
    const verStr = getStr(r, ['Version', 'ProgramVersion', 'ProgVersion']);
    const progName = getStr(r, ['ProgramName', 'Program Name']);
    if (verStr || progName) {
      version = [progName, verStr].filter(Boolean).join(' ').trim();
    }
    const cfCode = getStr(r, ['ConcFrmCode', 'Concrete Frame Code']);
    if (cfCode) concCode = cfCode;

    const currUnits = getStr(r, ['CurrUnits', 'Current Units', 'Units', 'Database Units']);
    if (currUnits) {
      const parsed = parseUnitString(currUnits);
      if (parsed) {
        return {
          unit: parsed,
          note: `由 Program Control 自動偵測：${currUnits} → ${ETABS_UNIT_SYSTEMS[parsed].label}`,
          version,
          concCode,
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
          concCode,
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
        concCode,
      };
    }
    if (med >= 150) {
      return {
        unit: 'tf_cm',
        note: `依樓層高度數值（中位數 ${med}）推斷長度單位為 cm，若力單位不同請手動調整`,
        version,
        concCode,
      };
    }
  }

  return {
    unit: 'tf_m',
    note: '未偵測到 Program Control 單位表，預設為 tf, m（若尺寸異常請核對 ETABS 匯出單位並切換）',
    version,
    concCode,
  };
}

/** Infer concrete f'c (kgf/cm²) from a Taiwanese ETABS material name such as BEAM280 / SBEAM280 / COL350 / OTHER280 */
function inferFcFromMaterialName(matName: string): number | undefined {
  const m = matName.match(/(?:BEAM|SBEAM|COL|CONC|SLAB|WALL|SHELL|OTHER|FC|B|C|W)\D*(\d{3})(?!\d)/i);
  if (!m) return undefined;
  const val = parseInt(m[1], 10);
  return val >= 140 && val <= 900 ? val : undefined;
}

/** Parse numeric percentage or ratio string such as "1.34 %" -> 1.34 */
function parseRebarRatioPercent(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 0 ? Number((raw <= 0.12 ? raw * 100 : raw).toFixed(2)) : undefined;
  }
  if (typeof raw === 'string') {
    const m = raw.match(/([\d.]+)\s*%/);
    if (m) {
      const v = parseFloat(m[1]);
      return Number.isFinite(v) && v > 0 ? Number(v.toFixed(2)) : undefined;
    }
  }
  return undefined;
}

function isTruthyFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return s === 'yes' || s === 'true' || s === '1';
  }
  return false;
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
    ['樓層定義 (Stories)', ['Story Definitions', 'Story Data']],
    ['基底高程 (Base Elev)', ['Tower and Base Story Definitions']],
    ['結構軸線 (Grid Lines)', ['Grid Definitions - Grid Lines']],
    ['混凝土材料 (Concrete)', ['Material Properties - Concrete Data']],
    ['鋼筋材料 (Rebar Mat)', ['Material Properties - Rebar Data']],
    ['節點幾何 (Point Conn)', ['Point Object Connectivity', 'Point Coordinates']],
    ['節點座標 (Joint Coord)', ['Joint Coordinates', 'Objects and Elements - Joints']],
    ['支承束制 (Restraints)', ['Joint Assignments - Restraints']],
    ['梁構件幾何 (Beams)', ['Beam Object Connectivity']],
    ['柱構件幾何 (Columns)', ['Column Object Connectivity']],
    ['斜撐幾何 (Braces)', ['Brace Object Connectivity']],
    ['桿件幾何總表 (Frames)', ['Frame Object Connectivity', 'Objects and Elements - Frames']],
    ['剪力牆幾何 (Walls)', ['Wall Object Connectivity', 'Area Object Connectivity', 'Objects and Elements - Areas']],
    ['構件斷面指定 (Sections)', ['Frame Assignments - Section Properties', 'Frame Section Assignments', 'Frame Assignments - Summary']],
    ['端點鉸接 (Releases)', ['Frame Assignments - Releases and Partial Fixity']],
    ['矩形混凝土斷面 (RC Sec)', ['Frame Section Property Definitions - Concrete Rectangular', 'Frame Section Property Definitions - Summary']],
    ['梁配筋參數 (Beam Reinf)', ['Frame Section Property Definitions - Concrete Beam Reinforcing']],
    ['柱配筋參數 (Col Reinf)', ['Frame Section Property Definitions - Concrete Column Reinforcing']],
    ['梁設計結果 (Beam Design)', ['Concrete Beam Design Summary']],
    ['梁彎矩包絡 (Beam Flex)', ['Concrete Beam Flexure Envelope']],
    ['梁剪力包絡 (Beam Shear)', ['Concrete Beam Shear Envelope']],
    ['柱設計結果 (Col Design)', ['Concrete Column Design Summary']],
    ['柱雙軸包絡 (Col PMM)', ['Concrete Column PMM Envelope']],
    ['柱剪力包絡 (Col Shear)', ['Concrete Column Shear Envelope']],
    ['接頭檢核 (Joint Design)', ['Concrete Joint Design Summary', 'Concrete Joint Envelope']],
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

  const { unit, note, version, concCode } = detectUnitSystemAndVersion(reader, allTableNames);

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
  const hasConcreteDesign = Boolean(
    findTableName(allTableNames, [
      'Concrete Beam Design Summary',
      'Concrete Beam Flexure Envelope',
      'Concrete Column Design Summary',
      'Concrete Column PMM Envelope',
    ])
  );

  // Recommend all non-modal cases (putting design combinations first if user trims manually)
  const availableCases = Array.from(caseSet);
  const nonModalCases = availableCases.filter((c) => inferLoadCaseCategory(c) !== 'modal');
  const recommendedCases = nonModalCases.length > 0 ? nonModalCases : availableCases;

  // Quick concrete / rebar material preview hint
  const ufPreview = ETABS_UNIT_SYSTEMS[unit];
  const stressPreview = ((ufPreview.forceToKn / 9.80665) * 1000) / Math.pow(ufPreview.lengthToM * 100, 2);
  const matListTbl = findTableName(allTableNames, ['Material List by Object Type']);
  const concDataTbl = findTableName(allTableNames, ['Material Properties - Concrete Data']);
  const rebarDataTbl = findTableName(allTableNames, ['Material Properties - Rebar Data']);
  const fcHintMap = new Map<string, number>();
  for (const r of readTableRows(reader, concDataTbl)) {
    if (isUnitMetaRow(r)) continue;
    const mn = getStr(r, ['Material', 'Name']);
    const fcRaw = getNumStrict(r, ['Fc', "f'c"]);
    if (mn && fcRaw !== null) {
      const fcVal = Math.round(fcRaw * stressPreview);
      if (fcVal >= 140 && fcVal <= 1200) fcHintMap.set(mn, fcVal);
    }
  }
  const usedFcSet = new Set<number>();
  for (const r of readTableRows(reader, matListTbl)) {
    if (isUnitMetaRow(r)) continue;
    const objType = getStr(r, ['Object Type']).toLowerCase();
    const mn = getStr(r, ['Material']);
    if (!mn || (!objType.includes('beam') && !objType.includes('col'))) continue;
    const fc = fcHintMap.get(mn) ?? inferFcFromMaterialName(mn);
    if (fc) usedFcSet.add(fc);
  }
  const fyHintVals: number[] = [];
  for (const r of readTableRows(reader, rebarDataTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fyRaw = getNumStrict(r, ['Fy']);
    if (fyRaw !== null) {
      const fyVal = Math.round(fyRaw * stressPreview);
      if (fyVal >= 2400 && fyVal <= 8500) fyHintVals.push(fyVal);
    }
  }
  const fcLabel =
    usedFcSet.size > 0
      ? `f'c=${Array.from(usedFcSet).sort((a, b) => a - b).join('/')}`
      : '';
  const fyLabel = fyHintVals.length > 0 ? `fy=${Math.round(fyHintVals[fyHintVals.length - 1])}` : '';
  const materialSummaryHint = [fcLabel, fyLabel].filter(Boolean).join(' · ')
    ? `${[fcLabel, fyLabel].filter(Boolean).join(' · ')} kgf/cm²`
    : undefined;

  return {
    fileName,
    fileSizeBytes: bytes.byteLength,
    allTableNames,
    detectedTables,
    detectedUnits: unit,
    detectedUnitNote: note,
    availableCases,
    recommendedCases,
    hasExactGeometry: hasPoints && (hasConn || hasWalls),
    hasAnyForces,
    hasWalls,
    hasConcreteDesign,
    etabsVersionHint: version,
    designCodeHint: concCode,
    materialSummaryHint,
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
  const lenToCm = uf.lengthToM * 100;
  const areaToCm2 = lenToCm * lenToCm;
  const areaPerLenToCm2PerCm = lenToCm;
  const stressToKgfCm2 = ((uf.forceToKn / 9.80665) * 1000) / areaToCm2;
  const warnings: string[] = [];

  const { version: etabsVersionDetected, concCode: concDesignCode } = detectUnitSystemAndVersion(
    reader,
    allTables
  );
  const projInfoRows = readTableRows(reader, findTableName(allTables, ['Project Information'])).filter(
    (r) => !isUnitMetaRow(r)
  );
  const projectModelName = projInfoRows.length > 0 ? getStr(projInfoRows[0], ['Model Name', 'Project Name']) : '';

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

  // 1. Read Stories & optional BASE elevation (including ETABS v21–v23 "BSElev" column!)
  const storyTbl = findTableName(allTables, ['Story Definitions', 'Story Data']);
  const storyRows = readTableRows(reader, storyTbl).filter((r) => !isUnitMetaRow(r));
  const storiesRaw: StoryDef[] = [];
  const seenStoryName = new Set<string>();
  let primaryTower: string | null = null;
  let explicitBaseElev: number | null = null;

  for (const r of storyRows) {
    const name = getStr(r, ['Name', 'Story', 'StoryName']);
    if (!name) continue;
    const tower = getStr(r, ['Tower', 'TowerName']);
    if (tower) {
      if (primaryTower === null) primaryTower = tower;
      else if (tower !== primaryTower && seenStoryName.has(name.trim().toUpperCase())) continue;
    }
    const elevVal = getNumStrict(r, ['Elevation', 'Elev', 'Z', 'BSElev', 'Base Elevation', 'BaseElev']);
    if (name.toUpperCase() === 'BASE') {
      if (elevVal !== null && explicitBaseElev === null) explicitBaseElev = elevVal * uf.lengthToM;
      continue;
    }
    const normName = name.trim().toUpperCase();
    if (seenStoryName.has(normName)) continue;
    seenStoryName.add(normName);
    const hRaw = getNumStrict(r, ['Height', 'StoryHeight', 'H']);
    const h = hRaw !== null && hRaw > 0 ? hRaw * uf.lengthToM : 3.6;
    storiesRaw.push({
      name,
      height: Number(Math.max(h, 0.5).toFixed(3)),
      elevation: elevVal !== null ? Number((elevVal * uf.lengthToM).toFixed(3)) : NaN,
    });
  }

  // Always check Tower and Base Story Definitions specifically for BSElev / Base Elevation!
  if (explicitBaseElev === null) {
    const towerTbl = findTableName(allTables, ['Tower and Base Story Definitions']);
    if (towerTbl && towerTbl !== storyTbl) {
      for (const r of readTableRows(reader, towerTbl)) {
        if (isUnitMetaRow(r)) continue;
        const be = getNumStrict(r, ['BSElev', 'BS Elev', 'Base Elevation', 'BaseElev', 'Elevation']);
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

  // Build per-story median Z map from actual Point Object Connectivity nodes so Story elevations match geometry 100%
  const storyNodeZs = new Map<string, number[]>();
  for (const n of nodes) {
    if (!n.story) continue;
    const key = n.story.trim().toUpperCase();
    let list = storyNodeZs.get(key);
    if (!list) {
      list = [];
      storyNodeZs.set(key, list);
    }
    list.push(n.z);
  }
  const getMedianStoryNodeZ = (storyName: string): number | null => {
    const zs = storyNodeZs.get(storyName.trim().toUpperCase());
    if (!zs || zs.length === 0) return null;
    const sorted = [...zs].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  // Normalize stories (ETABS Story Definitions lists Roof top-down; anchor to BSElev and verify with real node Z!)
  let stories: StoryDef[] = [];
  if (storiesRaw.length > 0) {
    const hasElevs = storiesRaw.every((s) => !Number.isNaN(s.elevation));
    if (hasElevs) {
      stories = [...storiesRaw].sort((a, b) => a.elevation - b.elevation);
    } else {
      const bottomUp = [...storiesRaw].reverse();
      // If BSElev was missing, anchor bottom story directly to its real node median Z (if available)
      let startBaseZ = anchorBaseZ;
      if (explicitBaseElev === null) {
        const lowestNodeZ = getMedianStoryNodeZ(bottomUp[0].name);
        if (lowestNodeZ !== null) {
          startBaseZ = lowestNodeZ - bottomUp[0].height;
        }
      }
      let accum = startBaseZ;
      stories = bottomUp.map((s) => {
        accum += s.height;
        const exactNodeZ = getMedianStoryNodeZ(s.name);
        const resolvedElev =
          exactNodeZ !== null && Math.abs(exactNodeZ - accum) > 0.02
            ? exactNodeZ
            : accum;
        accum = resolvedElev;
        return { ...s, elevation: Number(resolvedElev.toFixed(3)) };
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

  // Read explicit Joint Assignments - Restraints so only actual restrained column bases are marked as supports
  const restrainedNodeIds = new Set<string>();
  const restraintTbl = findTableName(allTables, ['Joint Assignments - Restraints']);
  if (restraintTbl) {
    for (const r of readTableRows(reader, restraintTbl)) {
      if (isUnitMetaRow(r)) continue;
      const hasAnyRestraint =
        isTruthyFlag(getField(r, ['UX', 'U1'])) ||
        isTruthyFlag(getField(r, ['UY', 'U2'])) ||
        isTruthyFlag(getField(r, ['UZ', 'U3'])) ||
        isTruthyFlag(getField(r, ['RX', 'R1'])) ||
        isTruthyFlag(getField(r, ['RY', 'R2'])) ||
        isTruthyFlag(getField(r, ['RZ', 'R3']));
      if (!hasAnyRestraint) continue;
      const uid = getStr(r, ['UniqueName', 'Unique Name', 'Name']);
      const story = getStr(r, ['Story']);
      const label = getStr(r, ['Label', 'Joint', 'Point']);
      const matched =
        (uid ? nodeMap.get(uid) || nodeAliasMap.get(uid) : undefined) ||
        (story && label ? nodeAliasMap.get(`${story}::${label}`) || nodeAliasMap.get(`${story}-${label}`) : undefined) ||
        (label ? nodeAliasMap.get(label) : undefined);
      if (matched) restrainedNodeIds.add(matched.id);
    }
  }

  // Fill missing node.story & accurately mark base supports
  for (const n of nodes) {
    if (!n.story) {
      n.story = inferStoryFromZ(n.z, true);
    }
    if (restrainedNodeIds.size > 0) {
      n.isSupport = restrainedNodeIds.has(n.id);
    } else {
      n.isSupport = n.story.toUpperCase() === 'BASE' || (hasRealNodes && Math.abs(n.z - minNodeZ) < 0.18);
    }
  }

  // 2B. Parse Grid Definitions - Grid Lines (real ETABS X/Y axis labels & coordinates)
  const etabsGridLines: EtabsGridLineDef[] = [];
  const seenGridKey = new Set<string>();
  const gridTbl = findTableName(allTables, ['Grid Definitions - Grid Lines']);
  if (gridTbl) {
    let primaryGridSys: string | null = null;
    for (const r of readTableRows(reader, gridTbl)) {
      if (isUnitMetaRow(r)) continue;
      const vis = getStr(r, ['Visible']).toLowerCase();
      if (vis === 'no' || vis === 'false') continue;
      const explicitId = getStr(r, ['ID', 'GridID']);
      const gridSys = explicitId
        ? getStr(r, ['Name', 'GridSys', 'Grid System', 'CoordSys'])
        : getStr(r, ['GridSys', 'Grid System', 'CoordSys']);
      if (gridSys) {
        if (primaryGridSys === null) primaryGridSys = gridSys;
        else if (gridSys !== primaryGridSys) continue;
      }
      const lineType = getStr(r, ['Grid Line Type', 'LineType', 'Direction']).toUpperCase();
      const id = explicitId || getStr(r, ['Name']);
      const ordRaw = getNumStrict(r, ['Ordinate', 'Coord', 'Location']);
      if (!id || ordRaw === null) continue;
      const direction: 'X' | 'Y' | null = lineType.startsWith('X')
        ? 'X'
        : lineType.startsWith('Y')
          ? 'Y'
          : null;
      if (!direction) continue;
      const key = `${direction}::${id}`;
      if (seenGridKey.has(key)) continue;
      seenGridKey.add(key);
      etabsGridLines.push({
        id,
        direction,
        coord: Number((ordRaw * uf.lengthToM).toFixed(4)),
      });
    }
  }

  // 2C. Parse Concrete & Rebar Material Properties (f'c, fy, fys in kgf/cm²) + Beam/Column Reinforcing Covers
  const concreteFcByMat = new Map<string, number>();
  const concDataTbl = findTableName(allTables, ['Material Properties - Concrete Data']);
  if (concDataTbl) {
    for (const r of readTableRows(reader, concDataTbl)) {
      if (isUnitMetaRow(r)) continue;
      const mat = getStr(r, ['Material', 'Name']);
      const fcRaw = getNumStrict(r, ['Fc', "f'c"]);
      if (!mat || fcRaw === null) continue;
      const fcKgf = Math.round(fcRaw * stressToKgfCm2);
      if (fcKgf >= 140 && fcKgf <= 1200) {
        concreteFcByMat.set(mat, fcKgf);
      }
    }
  }

  const rebarFyByMat = new Map<string, number>();
  const rebarDataTbl = findTableName(allTables, ['Material Properties - Rebar Data']);
  if (rebarDataTbl) {
    for (const r of readTableRows(reader, rebarDataTbl)) {
      if (isUnitMetaRow(r)) continue;
      const mat = getStr(r, ['Material', 'Name']);
      const fyRaw = getNumStrict(r, ['Fy']);
      if (!mat || fyRaw === null) continue;
      const fyKgf = Math.round(fyRaw * stressToKgfCm2);
      if (fyKgf >= 2400 && fyKgf <= 8500) {
        rebarFyByMat.set(mat, fyKgf);
      }
    }
  }
  const defaultRebarFy =
    rebarFyByMat.get('RMAT') ??
    Array.from(rebarFyByMat.values()).find((v) => v >= 2800 && v <= 5600) ??
    undefined;

  const sectionReinfMap = new Map<
    string,
    { fyKgfCm2?: number; fysKgfCm2?: number; coverCm?: number; mainMat?: string; tieMat?: string }
  >();
  const beamReinfTbl = findTableName(allTables, [
    'Frame Section Property Definitions - Concrete Beam Reinforcing',
  ]);
  if (beamReinfTbl) {
    for (const r of readTableRows(reader, beamReinfTbl)) {
      if (isUnitMetaRow(r)) continue;
      const name = getStr(r, ['Name', 'Section']);
      if (!name) continue;
      const longMat = getStr(r, ['Longitudinal Bar Material', 'RebarMatLong']);
      const tieMat = getStr(r, ['Tie Bar Material', 'RebarMatConfine']);
      const topCov = getNumStrict(r, ['Top Cover', 'CoverTop']);
      const botCov = getNumStrict(r, ['Bottom Cover', 'CoverBot']);
      const covRaw = topCov ?? botCov;
      sectionReinfMap.set(name, {
        fyKgfCm2: rebarFyByMat.get(longMat) ?? defaultRebarFy,
        fysKgfCm2: rebarFyByMat.get(tieMat) ?? rebarFyByMat.get(longMat) ?? defaultRebarFy,
        coverCm: covRaw !== null && covRaw > 0 ? Number((covRaw * lenToCm).toFixed(1)) : undefined,
        mainMat: longMat || undefined,
        tieMat: tieMat || undefined,
      });
    }
  }
  const colReinfTbl = findTableName(allTables, [
    'Frame Section Property Definitions - Concrete Column Reinforcing',
  ]);
  if (colReinfTbl) {
    for (const r of readTableRows(reader, colReinfTbl)) {
      if (isUnitMetaRow(r)) continue;
      const name = getStr(r, ['Name', 'Section']);
      if (!name) continue;
      const longMat = getStr(r, ['Longitudinal Bar Material', 'RebarMatLong']);
      const tieMat = getStr(r, ['Tie Bar Material', 'RebarMatConfine']);
      const covRaw = getNumStrict(r, ['Clear Cover to Ties', 'Cover']);
      sectionReinfMap.set(name, {
        fyKgfCm2: rebarFyByMat.get(longMat) ?? defaultRebarFy,
        fysKgfCm2: rebarFyByMat.get(tieMat) ?? rebarFyByMat.get(longMat) ?? defaultRebarFy,
        coverCm: covRaw !== null && covRaw > 0 ? Number((covRaw * lenToCm).toFixed(1)) : undefined,
        mainMat: longMat || undefined,
        tieMat: tieMat || undefined,
      });
    }
  }

  // 2D. Parse Frame End Releases (detect hinged secondary beams)
  const frameReleaseMap = new Map<string, { m3I: boolean; m3J: boolean; m2I: boolean; m2J: boolean }>();
  const releaseTbl = findTableName(allTables, ['Frame Assignments - Releases and Partial Fixity']);
  if (releaseTbl) {
    for (const r of readTableRows(reader, releaseTbl)) {
      if (isUnitMetaRow(r)) continue;
      const uid = getStr(r, ['UniqueName', 'Unique Name', 'Name']);
      const story = getStr(r, ['Story']);
      const label = getStr(r, ['Label', 'Frame']);
      const rel = {
        m3I: isTruthyFlag(getField(r, ['M3I'])),
        m3J: isTruthyFlag(getField(r, ['M3J'])),
        m2I: isTruthyFlag(getField(r, ['M2I'])),
        m2J: isTruthyFlag(getField(r, ['M2J'])),
      };
      if (rel.m3I || rel.m3J || rel.m2I || rel.m2J) {
        if (uid) frameReleaseMap.set(uid, rel);
        if (story && label) frameReleaseMap.set(`${story}-${label}`, rel);
      }
    }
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

      const cleanLabel = rawLabel ? stripStoryPrefixFromLabel(story, rawLabel) : id;
      const storyLabelKey = `${story}-${cleanLabel}`;
      const label = cleanLabel || id;
      const secName =
        frameSectionLookup.get(uid) ||
        frameSectionLookup.get(storyLabelKey) ||
        (rawLabel ? frameSectionLookup.get(`${story}-${rawLabel}`) : undefined) ||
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

      const reinf = sectionReinfMap.get(secName);
      const matName = secDim?.material || "fc'=350 kgf/cm²";
      const fcKgfCm2 = concreteFcByMat.get(matName) ?? inferFcFromMaterialName(matName);
      const fyKgfCm2 = reinf?.fyKgfCm2 ?? defaultRebarFy;
      const fysKgfCm2 = reinf?.fysKgfCm2 ?? fyKgfCm2;
      const endReleases =
        frameReleaseMap.get(uid) ||
        frameReleaseMap.get(storyLabelKey) ||
        (rawLabel ? frameReleaseMap.get(`${story}-${rawLabel}`) : undefined);
      const isSecondaryBeam =
        mtype === 'beam' &&
        Boolean(
          endReleases?.m3I ||
            endReleases?.m3J ||
            /^SB/i.test(secName) ||
            /SBEAM/i.test(matName)
        );

      const fr: FrameDef = {
        id,
        label,
        type: mtype,
        story,
        nodeI: nI.id,
        nodeJ: nJ.id,
        section: secName,
        material: matName,
        ...(fcKgfCm2 ? { fcKgfCm2 } : {}),
        ...(fyKgfCm2 ? { fyKgfCm2 } : {}),
        ...(fysKgfCm2 ? { fysKgfCm2 } : {}),
        ...(reinf?.coverCm ? { coverCm: reinf.coverCm } : {}),
        ...(isSecondaryBeam ? { isSecondaryBeam: true } : {}),
        ...(endReleases ? { endReleases } : {}),
        width: Number(Math.max(0.18, width).toFixed(3)),
        depth: Number(Math.max(0.2, depth).toFixed(3)),
        length: Number(len.toFixed(3)),
      };
      frames.push(fr);
      frameById.set(id, fr);
      seenEdgeKey.add(edgeA);
      frameKeyAlias.set(id, id);
      frameKeyAlias.set(storyLabelKey, id);
      if (rawLabel) frameKeyAlias.set(`${story}-${rawLabel}`, id);
      if (!frameKeyAlias.has(label)) frameKeyAlias.set(label, id);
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
      const rawWallLabel = getStr(r, ['Label', 'WallBay', 'ObjName'], uid);
      walls.push({
        id: uid,
        label: stripStoryPrefixFromLabel(story, rawWallLabel) || uid,
        story,
        nodeIds: cornerNodes.map((n) => n.id),
        thickness: 0.25,
      });
      seenWallId.add(uid);
    }
  }

  // 4C. Parse ETABS Concrete Design Summary & Envelope Tables (ACI 318-19 / 14 / 11 / 08, etc.)
  const resolveFrameIdForDesign = (row: RawRow): string | undefined => {
    const uid = getStr(row, ['UniqueName', 'Unique Name', 'Name']);
    const story = getStr(row, ['Story']);
    const label = getStr(row, ['Label', 'Beam', 'Column', 'Frame']);
    return (
      (uid ? frameKeyAlias.get(uid) : undefined) ||
      (story && label ? frameKeyAlias.get(`${story}-${label}`) : undefined) ||
      (label ? frameKeyAlias.get(label) : undefined)
    );
  };

  interface BeamDesignAccum {
    asTopI: number;
    asBotI: number;
    asTopM: number;
    asBotM: number;
    asTopJ: number;
    asBotJ: number;
    muNegI: number;
    muPosI: number;
    muNegM: number;
    muPosM: number;
    muNegJ: number;
    muPosJ: number;
    vRebarI: number;
    vRebarM: number;
    vRebarJ: number;
    vuI: number;
    vuM: number;
    vuJ: number;
    governingCombo?: string;
  }
  const beamDesignAcc = new Map<string, BeamDesignAccum>();
  const getBeamAcc = (fid: string): BeamDesignAccum => {
    let acc = beamDesignAcc.get(fid);
    if (!acc) {
      acc = {
        asTopI: 0, asBotI: 0, asTopM: 0, asBotM: 0, asTopJ: 0, asBotJ: 0,
        muNegI: 0, muPosI: 0, muNegM: 0, muPosM: 0, muNegJ: 0, muPosJ: 0,
        vRebarI: 0, vRebarM: 0, vRebarJ: 0, vuI: 0, vuM: 0, vuJ: 0,
      };
      beamDesignAcc.set(fid, acc);
    }
    return acc;
  };

  const beamFlexTbl = findTableName(allTables, ['Concrete Beam Flexure Envelope']);
  for (const r of readTableRows(reader, beamFlexTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fid = resolveFrameIdForDesign(r);
    if (!fid) continue;
    const acc = getBeamAcc(fid);
    const loc = getStr(r, ['Location']).toLowerCase();
    const asTop = Math.max(0, getNum(r, ['As Top', 'AsTop'], 0)) * areaToCm2;
    const asBot = Math.max(0, getNum(r, ['As Bot', 'AsBot'], 0)) * areaToCm2;
    const muNeg = Math.abs(getNum(r, ['-ve Moment', 'NegMoment'], 0)) * uf.momentToKnm;
    const muPos = Math.abs(getNum(r, ['+ve Moment', 'PosMoment'], 0)) * uf.momentToKnm;
    const combo = getStr(r, ['-ve Moment Combo', '+ve Moment Combo']);
    if (combo && !acc.governingCombo) acc.governingCombo = combo;
    if (loc.includes('i')) {
      acc.asTopI = Math.max(acc.asTopI, asTop);
      acc.asBotI = Math.max(acc.asBotI, asBot);
      acc.muNegI = Math.max(acc.muNegI, muNeg);
      acc.muPosI = Math.max(acc.muPosI, muPos);
    } else if (loc.includes('j')) {
      acc.asTopJ = Math.max(acc.asTopJ, asTop);
      acc.asBotJ = Math.max(acc.asBotJ, asBot);
      acc.muNegJ = Math.max(acc.muNegJ, muNeg);
      acc.muPosJ = Math.max(acc.muPosJ, muPos);
    } else {
      acc.asTopM = Math.max(acc.asTopM, asTop);
      acc.asBotM = Math.max(acc.asBotM, asBot);
      acc.muNegM = Math.max(acc.muNegM, muNeg);
      acc.muPosM = Math.max(acc.muPosM, muPos);
    }
  }

  const beamShearTbl = findTableName(allTables, ['Concrete Beam Shear Envelope']);
  for (const r of readTableRows(reader, beamShearTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fid = resolveFrameIdForDesign(r);
    if (!fid) continue;
    const acc = getBeamAcc(fid);
    const loc = getStr(r, ['Location']).toLowerCase();
    const vu = Math.abs(getNum(r, ['Shear Force', 'Vu'], 0)) * uf.forceToKn;
    const vRebar = Math.max(0, getNum(r, ['VRebar (Av/s)', 'VRebar'], 0)) * areaPerLenToCm2PerCm;
    const tTrn = Math.max(0, getNum(r, ['TTrnRebar (At/s)', 'TTrnRebar'], 0)) * areaPerLenToCm2PerCm;
    const totalTrn = vRebar + 2 * tTrn;
    if (loc.includes('i')) {
      acc.vuI = Math.max(acc.vuI, vu);
      acc.vRebarI = Math.max(acc.vRebarI, totalTrn);
    } else if (loc.includes('j')) {
      acc.vuJ = Math.max(acc.vuJ, vu);
      acc.vRebarJ = Math.max(acc.vRebarJ, totalTrn);
    } else {
      acc.vuM = Math.max(acc.vuM, vu);
      acc.vRebarM = Math.max(acc.vRebarM, totalTrn);
    }
  }

  const beamSumTbl = findTableName(allTables, ['Concrete Beam Design Summary']);
  for (const r of readTableRows(reader, beamSumTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fid = resolveFrameIdForDesign(r);
    if (!fid) continue;
    const fr = frameById.get(fid);
    if (!fr) continue;
    const acc = getBeamAcc(fid);
    const staM = getNum(r, ['Station'], 0) * uf.lengthToM;
    const ratio = staM / Math.max(fr.length, 0.01);
    // Prefer AsTopTotal / AsBotTotal (flexure + torsion Al) when present
    const asTop =
      Math.max(
        getNum(r, ['AsTopTotal'], 0),
        getNum(r, ['AsTop'], 0)
      ) * areaToCm2;
    const asBot =
      Math.max(
        getNum(r, ['AsBotTotal'], 0),
        getNum(r, ['AsBot'], 0)
      ) * areaToCm2;
    const vTrn =
      Math.max(
        getNum(r, ['AtTrnTotal'], 0),
        getNum(r, ['VRebar'], 0) + 2 * getNum(r, ['TTrnRebar'], 0)
      ) * areaPerLenToCm2PerCm;
    const combo = getStr(r, ['AsTopCombo', 'AsBotCombo', 'VCombo']);
    if (combo && !acc.governingCombo) acc.governingCombo = combo;

    if (ratio <= 0.25) {
      acc.asTopI = Math.max(acc.asTopI, asTop);
      acc.asBotI = Math.max(acc.asBotI, asBot);
      acc.vRebarI = Math.max(acc.vRebarI, vTrn);
    } else if (ratio >= 0.75) {
      acc.asTopJ = Math.max(acc.asTopJ, asTop);
      acc.asBotJ = Math.max(acc.asBotJ, asBot);
      acc.vRebarJ = Math.max(acc.vRebarJ, vTrn);
    } else {
      acc.asTopM = Math.max(acc.asTopM, asTop);
      acc.asBotM = Math.max(acc.asBotM, asBot);
      acc.vRebarM = Math.max(acc.vRebarM, vTrn);
    }
  }

  let etabsDesignBeamCount = 0;
  for (const [fid, acc] of beamDesignAcc) {
    const fr = frameById.get(fid);
    if (!fr || fr.type !== 'beam') continue;
    const maxAs = Math.max(acc.asTopI, acc.asBotI, acc.asTopM, acc.asBotM, acc.asTopJ, acc.asBotJ);
    if (maxAs <= 0) continue;
    const rec: EtabsBeamDesignRecord = {
      kind: 'beam',
      designCode: concDesignCode,
      asTopICm2: Number(acc.asTopI.toFixed(2)),
      asBotICm2: Number(acc.asBotI.toFixed(2)),
      asTopMCm2: Number(acc.asTopM.toFixed(2)),
      asBotMCm2: Number(acc.asBotM.toFixed(2)),
      asTopJCm2: Number(acc.asTopJ.toFixed(2)),
      asBotJCm2: Number(acc.asBotJ.toFixed(2)),
      ...(acc.muNegI > 0 ? { muNegIKnm: Number(acc.muNegI.toFixed(1)) } : {}),
      ...(acc.muPosI > 0 ? { muPosIKnm: Number(acc.muPosI.toFixed(1)) } : {}),
      ...(acc.muNegM > 0 ? { muNegMKnm: Number(acc.muNegM.toFixed(1)) } : {}),
      ...(acc.muPosM > 0 ? { muPosMKnm: Number(acc.muPosM.toFixed(1)) } : {}),
      ...(acc.muNegJ > 0 ? { muNegJKnm: Number(acc.muNegJ.toFixed(1)) } : {}),
      ...(acc.muPosJ > 0 ? { muPosJKnm: Number(acc.muPosJ.toFixed(1)) } : {}),
      ...(acc.vRebarI > 0 ? { vRebarICm2PerCm: Number(acc.vRebarI.toFixed(4)) } : {}),
      ...(acc.vRebarM > 0 ? { vRebarMCm2PerCm: Number(acc.vRebarM.toFixed(4)) } : {}),
      ...(acc.vRebarJ > 0 ? { vRebarJCm2PerCm: Number(acc.vRebarJ.toFixed(4)) } : {}),
      ...(acc.vuI > 0 ? { vuIKn: Number(acc.vuI.toFixed(1)) } : {}),
      ...(acc.vuM > 0 ? { vuMKn: Number(acc.vuM.toFixed(1)) } : {}),
      ...(acc.vuJ > 0 ? { vuJKn: Number(acc.vuJ.toFixed(1)) } : {}),
      ...(acc.governingCombo ? { governingCombo: acc.governingCombo } : {}),
      summaryText: `ETABS ${concDesignCode || 'ACI'} As(上/下): I=${acc.asTopI.toFixed(1)}/${acc.asBotI.toFixed(1)}, M=${acc.asTopM.toFixed(1)}/${acc.asBotM.toFixed(1)}, J=${acc.asTopJ.toFixed(1)}/${acc.asBotJ.toFixed(1)} cm²`,
    };
    fr.etabsDesign = rec;
    etabsDesignBeamCount++;
  }

  interface ColDesignAccum {
    asReq: number;
    asMin: number;
    rebarRatioPct: number;
    puKn: number;
    mMajorKnm: number;
    mMinorKnm: number;
    mBiaxialKnm: number;
    vMajorKn: number;
    vMinorKn: number;
    atMajor: number;
    atMinor: number;
    bcMajorRatio: number;
    bcMinorRatio: number;
    jsMajorRatio: number;
    jsMinorRatio: number;
    pmmCombo?: string;
    vCombo?: string;
  }
  const colDesignAcc = new Map<string, ColDesignAccum>();
  const getColAcc = (fid: string): ColDesignAccum => {
    let acc = colDesignAcc.get(fid);
    if (!acc) {
      acc = {
        asReq: 0, asMin: 0, rebarRatioPct: 0, puKn: 0, mMajorKnm: 0, mMinorKnm: 0, mBiaxialKnm: 0,
        vMajorKn: 0, vMinorKn: 0, atMajor: 0, atMinor: 0,
        bcMajorRatio: 0, bcMinorRatio: 0, jsMajorRatio: 0, jsMinorRatio: 0,
      };
      colDesignAcc.set(fid, acc);
    }
    return acc;
  };

  const colSumTbl = findTableName(allTables, ['Concrete Column Design Summary']);
  for (const r of readTableRows(reader, colSumTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fid = resolveFrameIdForDesign(r);
    if (!fid) continue;
    const acc = getColAcc(fid);
    const asReq = Math.max(0, getNum(r, ['As'], 0)) * areaToCm2;
    const asMin = Math.max(0, getNum(r, ['AsMin'], 0)) * areaToCm2;
    const vMaj = Math.max(0, getNum(r, ['VMajRebar'], 0)) * areaPerLenToCm2PerCm;
    const vMin = Math.max(0, getNum(r, ['VMinRebar'], 0)) * areaPerLenToCm2PerCm;
    if (asReq >= acc.asReq) {
      acc.asReq = asReq;
      const pc = getStr(r, ['PMMCombo']);
      if (pc) acc.pmmCombo = pc;
    }
    acc.asMin = Math.max(acc.asMin, asMin);
    acc.atMajor = Math.max(acc.atMajor, vMaj);
    acc.atMinor = Math.max(acc.atMinor, vMin);
    const vc = getStr(r, ['VMajCombo', 'VMinCombo']);
    if (vc && !acc.vCombo) acc.vCombo = vc;
  }

  const colPmmTbl = findTableName(allTables, ['Concrete Column PMM Envelope']);
  for (const r of readTableRows(reader, colPmmTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fid = resolveFrameIdForDesign(r);
    if (!fid) continue;
    const acc = getColAcc(fid);
    // In ETABS Concrete Column PMM Envelope, P is positive in compression
    const pVal = Math.abs(getNum(r, ['P'], 0)) * uf.forceToKn;
    const mMaj = Math.abs(getNum(r, ['M Major', 'MMajor', 'M3'], 0)) * uf.momentToKnm;
    const mMin = Math.abs(getNum(r, ['M Minor', 'MMinor', 'M2'], 0)) * uf.momentToKnm;
    const mBiax = Math.hypot(mMaj, mMin);
    const pct = parseRebarRatioPercent(getField(r, ['PMM Ratio or Rebar %', 'Rebar %', 'RebarRatio']));
    acc.puKn = Math.max(acc.puKn, pVal);
    acc.mMajorKnm = Math.max(acc.mMajorKnm, mMaj);
    acc.mMinorKnm = Math.max(acc.mMinorKnm, mMin);
    acc.mBiaxialKnm = Math.max(acc.mBiaxialKnm, mBiax);
    if (pct !== undefined) acc.rebarRatioPct = Math.max(acc.rebarRatioPct, pct);
    const pc = getStr(r, ['PMM Combo', 'PMMCombo']);
    if (pc && !acc.pmmCombo) acc.pmmCombo = pc;
  }

  const colShearTbl = findTableName(allTables, ['Concrete Column Shear Envelope']);
  for (const r of readTableRows(reader, colShearTbl)) {
    if (isUnitMetaRow(r)) continue;
    const fid = resolveFrameIdForDesign(r);
    if (!fid) continue;
    const acc = getColAcc(fid);
    const vMaj = Math.abs(getNum(r, ['V Major', 'VMajor', 'V2'], 0)) * uf.forceToKn;
    const vMin = Math.abs(getNum(r, ['V Minor', 'VMinor', 'V3'], 0)) * uf.forceToKn;
    const atMaj = Math.max(0, getNum(r, ['At Major', 'AtMajor'], 0)) * areaPerLenToCm2PerCm;
    const atMin = Math.max(0, getNum(r, ['At Minor', 'AtMinor'], 0)) * areaPerLenToCm2PerCm;
    acc.vMajorKn = Math.max(acc.vMajorKn, vMaj);
    acc.vMinorKn = Math.max(acc.vMinorKn, vMin);
    acc.atMajor = Math.max(acc.atMajor, atMaj);
    acc.atMinor = Math.max(acc.atMinor, atMin);
    const vc = getStr(r, ['V Major Combo', 'V Minor Combo']);
    if (vc && !acc.vCombo) acc.vCombo = vc;
  }

  for (const jTbl of findAllTables(allTables, [
    ['Concrete Joint Design Summary'],
    ['Concrete Joint Envelope'],
  ])) {
    for (const r of readTableRows(reader, jTbl)) {
      if (isUnitMetaRow(r)) continue;
      const fid = resolveFrameIdForDesign(r);
      if (!fid) continue;
      const acc = getColAcc(fid);
      acc.bcMajorRatio = Math.max(acc.bcMajorRatio, getNum(r, ['BCMajRatio', 'B/C Major Ratio'], 0));
      acc.bcMinorRatio = Math.max(acc.bcMinorRatio, getNum(r, ['BCMinRatio', 'B/C Minor Ratio'], 0));
      acc.jsMajorRatio = Math.max(acc.jsMajorRatio, getNum(r, ['JSMajRatio', 'JS Major Ratio'], 0));
      acc.jsMinorRatio = Math.max(acc.jsMinorRatio, getNum(r, ['JSMinRatio', 'JS Minor Ratio'], 0));
    }
  }

  let etabsDesignColumnCount = 0;
  for (const [fid, acc] of colDesignAcc) {
    const fr = frameById.get(fid);
    if (!fr || fr.type !== 'column') continue;
    if (acc.asReq <= 0 && acc.rebarRatioPct <= 0) continue;
    const agCm2 = Math.max(fr.width * 100, 20) * Math.max(fr.depth * 100, 20);
    const asReqCm2 = acc.asReq > 0 ? acc.asReq : (acc.rebarRatioPct / 100) * agCm2;
    const rec: EtabsColumnDesignRecord = {
      kind: 'column',
      designCode: concDesignCode,
      asReqCm2: Number(asReqCm2.toFixed(2)),
      ...(acc.asMin > 0 ? { asMinCm2: Number(acc.asMin.toFixed(2)) } : {}),
      ...(acc.rebarRatioPct > 0 ? { rebarRatioPct: Number(acc.rebarRatioPct.toFixed(2)) } : {}),
      ...(acc.puKn > 0 ? { puKn: Number(acc.puKn.toFixed(1)) } : {}),
      ...(acc.mMajorKnm > 0 ? { mMajorKnm: Number(acc.mMajorKnm.toFixed(1)) } : {}),
      ...(acc.mMinorKnm > 0 ? { mMinorKnm: Number(acc.mMinorKnm.toFixed(1)) } : {}),
      ...(acc.mBiaxialKnm > 0 ? { mBiaxialKnm: Number(acc.mBiaxialKnm.toFixed(1)) } : {}),
      ...(acc.vMajorKn > 0 ? { vMajorKn: Number(acc.vMajorKn.toFixed(1)) } : {}),
      ...(acc.vMinorKn > 0 ? { vMinorKn: Number(acc.vMinorKn.toFixed(1)) } : {}),
      ...(acc.atMajor > 0 ? { atMajorCm2PerCm: Number(acc.atMajor.toFixed(4)) } : {}),
      ...(acc.atMinor > 0 ? { atMinorCm2PerCm: Number(acc.atMinor.toFixed(4)) } : {}),
      ...(acc.bcMajorRatio > 0 ? { bcMajorRatio: Number(acc.bcMajorRatio.toFixed(3)) } : {}),
      ...(acc.bcMinorRatio > 0 ? { bcMinorRatio: Number(acc.bcMinorRatio.toFixed(3)) } : {}),
      ...(acc.jsMajorRatio > 0 ? { jsMajorRatio: Number(acc.jsMajorRatio.toFixed(3)) } : {}),
      ...(acc.jsMinorRatio > 0 ? { jsMinorRatio: Number(acc.jsMinorRatio.toFixed(3)) } : {}),
      ...(acc.pmmCombo ? { pmmCombo: acc.pmmCombo } : {}),
      ...(acc.vCombo ? { vCombo: acc.vCombo } : {}),
      summaryText: `ETABS ${concDesignCode || 'ACI'} As=${asReqCm2.toFixed(1)}cm² (${(acc.rebarRatioPct || (asReqCm2 / agCm2) * 100).toFixed(2)}%)`,
    };
    fr.etabsDesign = rec;
    etabsDesignColumnCount++;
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
        const cleanSynthLabel = stripStoryPrefixFromLabel(story, rawLabel || uid) || rawLabel || uid;
        discoveredFrames.set(key, {
          id: key,
          label: cleanSynthLabel,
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
      const synthStoryKey = `${df.story}-${df.label}`;
      const secName =
        frameSectionLookup.get(df.id) ||
        frameSectionLookup.get(synthStoryKey) ||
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
      frameKeyAlias.set(synthStoryKey, fr.id);
      if (!frameKeyAlias.has(fr.label)) frameKeyAlias.set(fr.label, fr.id);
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
            label: `C${cid - 1}`,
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
            label: `B${bid - 1}`,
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

  const allCaseList = Array.from(allCasesSet);
  const defaultNonModalCases = allCaseList.filter((c) => inferLoadCaseCategory(c) !== 'modal');
  const chosenCaseNames =
    selectedCases && selectedCases.length > 0
      ? selectedCases.filter((c) => allCasesSet.has(c))
      : defaultNonModalCases.length > 0
        ? defaultNonModalCases
        : allCaseList;

  if (chosenCaseNames.length === 0) {
    chosenCaseNames.push('ACCDB_GEOMETRY');
  }
  const chosenSet = new Set(chosenCaseNames);

  // 7. Group Forces, Drifts, Shears, Displacements by Load Case
  //    Preserve ALL stations (no .slice(0,11) truncation), capture biaxial V3/M2/T, and keep both Max & Min M3 envelopes!
  const forcesByCaseAndFrame = new Map<string, Map<string, ForceStation[]>>();
  for (const { row } of allTaggedForceRows) {
    const cname = getStr(row, ['Output Case', 'OutputCase', 'Load Case/Combo', 'Case', 'LoadCase']);
    if (!cname || !chosenSet.has(cname)) continue;
    // Skip unscaled eigen mode shapes (Step Type = Mode) so they never distort structural member forces
    const stepType = getStr(row, ['Step Type', 'StepType']).toLowerCase();
    const caseType = getStr(row, ['Case Type', 'CaseType']).toLowerCase();
    if (stepType === 'mode' || caseType === 'linmodeigen') continue;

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
    const v3 = getNum(row, ['V3'], 0) * uf.forceToKn;
    const t = getNum(row, ['T'], 0) * uf.momentToKnm;
    const m2 = getNum(row, ['M2'], 0) * uf.momentToKnm;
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
      v3: Number(v3.toFixed(1)),
      m2: Number(m2.toFixed(1)),
      t: Number(t.toFixed(1)),
      m3Pos: Number(m3.toFixed(1)),
      m3Neg: Number(m3.toFixed(1)),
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
        if (!prev) {
          staMap.set(key, { ...st });
        } else {
          // Merge Max & Min envelope rows at the same station without losing opposite-sign bending or biaxial peaks
          prev.m3Pos = Math.max(prev.m3Pos ?? prev.m3, st.m3Pos ?? st.m3);
          prev.m3Neg = Math.min(prev.m3Neg ?? prev.m3, st.m3Neg ?? st.m3);
          if (Math.abs(st.m3) > Math.abs(prev.m3)) prev.m3 = st.m3;
          if (Math.abs(st.v2) > Math.abs(prev.v2)) prev.v2 = st.v2;
          if (Math.abs(st.p) > Math.abs(prev.p)) prev.p = st.p;
          if (Math.abs(st.v3 ?? 0) > Math.abs(prev.v3 ?? 0)) prev.v3 = st.v3 ?? 0;
          if (Math.abs(st.m2 ?? 0) > Math.abs(prev.m2 ?? 0)) prev.m2 = st.m2 ?? 0;
          if (Math.abs(st.t ?? 0) > Math.abs(prev.t ?? 0)) prev.t = st.t ?? 0;
        }
      }
      const stations = Array.from(staMap.values()).sort((a, b) => a.dist - b.dist);

      let maxP = 0;
      let maxV2 = 0;
      let maxM3 = 0;
      let maxV3 = 0;
      let maxM2 = 0;
      let maxT = 0;
      for (const st of stations) {
        if (Math.abs(st.p) > Math.abs(maxP)) maxP = st.p;
        if (Math.abs(st.v2) > Math.abs(maxV2)) maxV2 = st.v2;
        if (Math.abs(st.m3) > Math.abs(maxM3)) maxM3 = st.m3;
        if (Math.abs(st.v3 ?? 0) > Math.abs(maxV3)) maxV3 = st.v3 ?? 0;
        if (Math.abs(st.m2 ?? 0) > Math.abs(maxM2)) maxM2 = st.m2 ?? 0;
        if (Math.abs(st.t ?? 0) > Math.abs(maxT)) maxT = st.t ?? 0;
      }

      // Preserve ALL stations up to 25 (NEVER truncate J-end with .slice(0,11)!).
      // If a long member has > 25 stations, downsample evenly while ALWAYS keeping I-end (0) and J-end (last).
      let finalStations: ForceStation[];
      if (stations.length >= 2) {
        if (stations.length <= 25) {
          finalStations = stations;
        } else {
          const picked = new Set<number>([0, stations.length - 1, Math.floor(stations.length / 2)]);
          let peakMIdx = 0;
          let peakVIdx = 0;
          for (let k = 0; k < stations.length; k++) {
            if (Math.abs(stations[k].m3) > Math.abs(stations[peakMIdx].m3)) peakMIdx = k;
            if (Math.abs(stations[k].v2) > Math.abs(stations[peakVIdx].v2)) peakVIdx = k;
          }
          picked.add(peakMIdx);
          picked.add(peakVIdx);
          const step = (stations.length - 1) / 20;
          for (let sIdx = 1; sIdx < 20; sIdx++) picked.add(Math.round(sIdx * step));
          finalStations = Array.from(picked)
            .sort((a, b) => a - b)
            .map((idx) => stations[idx]);
        }
      } else {
        finalStations = [
          { ratio: 0, dist: 0, p: maxP, v2: maxV2, m3: maxM3, v3: maxV3, m2: maxM2, t: maxT },
          {
            ratio: 0.5,
            dist: Number((fr.length / 2).toFixed(2)),
            p: maxP,
            v2: 0,
            m3: Number((maxM3 * 0.5).toFixed(1)),
            v3: 0,
            m2: Number((maxM2 * 0.5).toFixed(1)),
            t: maxT,
          },
          { ratio: 1, dist: fr.length, p: maxP, v2: -maxV2, m3: -maxM3, v3: -maxV3, m2: -maxM2, t: maxT },
        ];
      }

      const bCm = Math.max(fr.width * 100, 30);
      const hCm = Math.max(fr.depth * 100, 45);
      const effM = Math.hypot(maxM3, maxM2);
      const effV = Math.max(Math.abs(maxV2), Math.abs(maxV3));
      const approxCapP = bCm * hCm * 1.45;
      const approxCapM = bCm * hCm * hCm * 0.0042;
      const approxCapV = bCm * hCm * 0.22;
      const pmmRatio = Number(Math.min(1.6, Math.abs(maxP) / approxCapP + effM / approxCapM).toFixed(3));
      const shearRatio = Number(Math.min(1.6, effV / approxCapV).toFixed(3));

      frameForces[fr.id] = {
        frameId: fr.id,
        maxP: Number(maxP.toFixed(1)),
        maxV2: Number(maxV2.toFixed(1)),
        maxM3: Number(maxM3.toFixed(1)),
        ...(Math.abs(maxV3) > 0.05 ? { maxV3: Number(maxV3.toFixed(1)) } : {}),
        ...(Math.abs(maxM2) > 0.05 ? { maxM2: Number(maxM2.toFixed(1)) } : {}),
        ...(Math.abs(maxT) > 0.05 ? { maxT: Number(maxT.toFixed(1)) } : {}),
        dcRatio: Number(Math.max(pmmRatio, shearRatio).toFixed(3)),
        pmmRatio,
        shearRatio,
        governingNote: fr.etabsDesign
          ? `由 ETABS .accdb (${fr.etabsDesign.summaryText}) 匯入`
          : '由 ETABS .accdb 內力匯入（可於 CAD 配筋圖依台灣規範精算）',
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

  // Build active ETABS concrete & rebar material summaries from actual building frames
  const matUsageCount = new Map<string, { name: string; fc: number; fy: number; fys: number; count: number }>();
  for (const fr of frames) {
    if (!fr.fcKgfCm2) continue;
    const fy = fr.fyKgfCm2 ?? defaultRebarFy ?? 4200;
    const fys = fr.fysKgfCm2 ?? fy;
    const key = `${fr.material}__${fr.fcKgfCm2}__${fy}__${fys}`;
    const cur = matUsageCount.get(key);
    if (cur) cur.count++;
    else matUsageCount.set(key, { name: fr.material, fc: fr.fcKgfCm2, fy, fys, count: 1 });
  }
  const etabsMaterials: MidasMaterialSummary[] = Array.from(matUsageCount.values())
    .sort((a, b) => b.count - a.count)
    .map((m) => ({
      name: m.name,
      fcMpa: Number(((m.fc * 9.80665) / 100).toFixed(2)),
      fcKgfCm2: m.fc,
      mainRebarGrade: `SD${Math.round(m.fy / 10)}`,
      subRebarGrade: `SD${Math.round(m.fys / 10)}`,
      fyKgfCm2: m.fy,
      fysKgfCm2: m.fys,
      designCode: concDesignCode || 'ACI 318',
    }));
  const etabsMaterial = etabsMaterials[0];

  const beamCount = frames.filter((f) => f.type === 'beam').length;
  const columnCount = frames.filter((f) => f.type === 'column').length;
  const braceCount = frames.filter((f) => f.type === 'brace').length;
  const modelTitle = projectModelName || fileName.replace(/\.(accdb|mdb)$/i, '');

  const rawModel: StructuralModel = {
    metadata: {
      id: `accdb-${Date.now()}`,
      name: fileName.replace(/\.(accdb|mdb)$/i, ''),
      description: `由 ${etabsVersionDetected || 'ETABS'} Access 資料庫匯入${
        projectModelName ? ` [${modelTitle}]` : ''
      }（${stories.length} 層 · ${beamCount} 梁 · ${columnCount} 柱${
        walls.length > 0 ? ` · ${walls.length} 牆` : ''
      }${
        etabsDesignBeamCount + etabsDesignColumnCount > 0
          ? ` · ACI 設計 ${etabsDesignBeamCount} 梁/${etabsDesignColumnCount} 柱`
          : ''
      } · 原始單位 ${uf.label}）`,
      units: {
        force: 'kN',
        length: 'm',
        moment: 'kN·m',
        displacement: 'mm',
      },
      designCode: concDesignCode
        ? `台灣建築物混凝土結構設計規範 (112年) / ETABS ${concDesignCode}`
        : '台灣建築物混凝土結構設計規範 (112年)',
      source: 'accdb',
      timestamp: new Date().toLocaleString('zh-TW'),
      etabsVersion: etabsVersionDetected || 'ETABS Access Export (.accdb)',
    },
    stories,
    nodes,
    frames,
    walls: walls.length > 0 ? walls : undefined,
    loadCases,
    resultsByCase,
    modalData,
    etabsGridLines: etabsGridLines.length > 0 ? etabsGridLines : undefined,
    etabsMaterial,
    etabsMaterials: etabsMaterials.length > 0 ? etabsMaterials : undefined,
  };

  // Normalize column story assignments cleanly under Taiwan floor-level convention (1F column sits between 1F and 2F)
  const model = normalizeModelColumnStories(rawModel);

  return {
    model,
    diagnostics: {
      usedSyntheticGeometry,
      nodeCount: nodes.length,
      beamCount,
      columnCount,
      braceCount,
      wallCount: walls.length,
      gridLineCount: etabsGridLines.length,
      restraintCount: restrainedNodeIds.size,
      etabsDesignBeamCount,
      etabsDesignColumnCount,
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
