import {
  CaseResults,
  ForceStation,
  FrameDef,
  FrameForceResult,
  LoadCaseCategory,
  LoadCaseDef,
  MemberType,
  MidasBarLayer,
  MidasBeamRebarDesign,
  MidasBeamSectionRebar,
  MidasColumnRebarDesign,
  MidasMaterialSummary,
  MidasMemberRebarDesign,
  MidasStirrupInfo,
  NodeDef,
  NodeDisplacement,
  StoryDef,
  StoryResponse,
  StructuralModel,
  WallDef,
} from '../types/structural';
import * as XLSX from 'xlsx';
import { ETABS_UNIT_SYSTEMS, EtabsUnitSystem } from './etabsAccdbParser';
import { inferColumnStoryName } from './storyConvention';

// ---------------------------------------------------------------------------
// Public Inspection & Diagnostic Types
// ---------------------------------------------------------------------------

export interface MidasTableStat {
  database: string; // 'ModelDB' | 'DesignDB' | 'SlabDB' | 'MGT'
  tableName: string;
  recordCount: number;
}

export interface MidasInspection {
  fileName: string;
  fileSizeBytes: number;
  fileFormat: 'mgn-xml' | 'mgt-text';
  encoding: string;
  projectName?: string;
  designCode?: string;
  rebarCode?: string;
  materialSummary?: string;
  detectedUnits: EtabsUnitSystem;
  detectedUnitNote: string;
  nodeCount: number;
  elementCount: number;
  beamMemberCount: number;
  columnMemberCount: number;
  wallCount: number;
  storyCount: number;
  sectionCount: number;
  beamRebarDesignCount: number;
  columnRebarDesignCount: number;
  beamSectRebarDesignCount?: number;
  columnSectRebarDesignCount?: number;
  tables: MidasTableStat[];
}

export interface MidasParseDiagnostics {
  nodeCount: number;
  beamCount: number;
  columnCount: number;
  braceCount: number;
  wallCount: number;
  storyCount: number;
  rebarMatchedFrames: number;
  propertyRebarMatchedFrames?: number;
  memberRebarMatchedFrames?: number;
  appliedForceRows: number;
  matchedForceFrames: number;
  warnings: string[];
}

export type MidasCsvKind = 'beamForce' | 'storyDrift' | 'storyShear' | 'unknown';

export type MidasFileProbeResult =
  | { kind: 'mgn-xml'; encoding: string }
  | { kind: 'mgt-text'; encoding: string }
  | { kind: 'access-db' }
  | { kind: 'json-text' }
  | { kind: 'proprietary-binary'; signatureHex: string; containerHint: string; guidance: string };

// ---------------------------------------------------------------------------
// Encoding Detection & Safe Multi-Encoding Decoder (EUC-KR / UTF-8 / Big5 / UTF-16)
// Ported from cdogkuro/Gen_Post `xml_reader.py`
// ---------------------------------------------------------------------------

export function detectXmlEncoding(bytes: ArrayBuffer): string | null {
  const u8 = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 320));
  let asciiHead = '';
  for (let i = 0; i < u8.length; i++) {
    const b = u8[i];
    if (b >= 0x20 && b <= 0x7e) asciiHead += String.fromCharCode(b);
  }
  const match = asciiHead.match(/encoding\s*=\s*['"]([^'"]+)['"]/i);
  return match ? match[1].trim().toLowerCase() : null;
}

export function decodeMidasText(bytes: ArrayBuffer): { text: string; encoding: string } {
  const u8 = new Uint8Array(bytes);
  if (u8.length === 0) return { text: '', encoding: 'utf-8' };

  // BOM checks
  if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: 'utf-8-bom' };
  }
  if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: 'utf-16le' };
  }
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: 'utf-16be' };
  }

  // XML declared encoding (Midas Gen .mgn files typically declare encoding='euc-kr')
  const declared = detectXmlEncoding(bytes);
  const candidates: string[] = [];
  if (declared) candidates.push(declared);
  candidates.push('utf-8', 'euc-kr', 'big5');

  const seen = new Set<string>();
  for (const enc of candidates) {
    const norm = enc === 'cp949' || enc === 'ks_c_5601-1987' ? 'euc-kr' : enc;
    if (seen.has(norm)) continue;
    seen.add(norm);
    try {
      const dec = new TextDecoder(norm, { fatal: true });
      return { text: dec.decode(u8), encoding: norm };
    } catch {
      // try next encoding
    }
  }

  // Permissive fallback
  try {
    return { text: new TextDecoder('euc-kr', { fatal: false }).decode(u8), encoding: 'euc-kr' };
  } catch {
    return { text: new TextDecoder('utf-8', { fatal: false }).decode(u8), encoding: 'utf-8' };
  }
}

export function probeMidasFile(bytes: ArrayBuffer, fileName: string): MidasFileProbeResult {
  const u8 = new Uint8Array(bytes);
  if (u8.length < 16) {
    return {
      kind: 'proprietary-binary',
      signatureHex: '',
      containerHint: '檔案過小或為空檔',
      guidance: `檔案「${fileName}」內容過短，無法識別為 Midas Gen 模型檔。`,
    };
  }

  const headAscii = Array.from(u8.subarray(0, Math.min(256, u8.length)))
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ' '))
    .join('');

  // Access DB (.accdb / .mdb)
  if (headAscii.includes('Standard ACE DB') || headAscii.includes('Standard Jet DB')) {
    return { kind: 'access-db' };
  }

  // Check if MGN XML (<DBPool ...> or <?xml ... <DBPool)
  const head1k = Array.from(u8.subarray(0, Math.min(1024, u8.length)))
    .map((b) => (b >= 9 && b <= 126 ? String.fromCharCode(b) : ' '))
    .join('');
  if (head1k.includes('<DBPool') || (head1k.includes('<?xml') && head1k.includes('ModelDB'))) {
    const { encoding } = decodeMidasText(bytes.slice(0, Math.min(512, bytes.byteLength)));
    return { kind: 'mgn-xml', encoding };
  }

  // Decode sample to check JSON or MGT text
  const { text: sample, encoding } = decodeMidasText(bytes.slice(0, Math.min(8192, bytes.byteLength)));
  const trimmed = sample.trimStart();

  if (trimmed.startsWith('{') && (trimmed.includes('"frames"') || trimmed.includes('"metadata"'))) {
    return { kind: 'json-text' };
  }

  // Printable ratio check
  let controlBytes = 0;
  const checkLen = Math.min(sample.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0 || (c < 32 && c !== 9 && c !== 10 && c !== 13)) controlBytes++;
  }
  const hasMgtMarkers = /(?:^|\r?\n)\s*\*(?:UNIT|NODE|ELEMENT|SECTION|STORY|VERSION|MATERIAL|STLDCASE)\b/i.test(
    sample
  );
  if (hasMgtMarkers || (checkLen > 32 && controlBytes / checkLen < 0.02)) {
    return { kind: 'mgt-text', encoding };
  }

  const signatureHex = Array.from(u8.subarray(0, 8))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
  const isOle = u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0;
  const isZip = u8[0] === 0x50 && u8[1] === 0x4b;
  const containerHint = isOle
    ? 'Microsoft OLE2 複合二進位檔 (Midas .mgb 專有專案檔)'
    : isZip
      ? 'ZIP 壓縮封裝檔'
      : `專有二進位檔 (Header: ${signatureHex})`;

  return {
    kind: 'proprietary-binary',
    signatureHex,
    containerHint,
    guidance: `偵測到「${fileName}」為 ${containerHint}。請於 Midas Gen 中匯出可供 Drawing / Gen_Post 讀取之 XML 格式 .mgn 檔案（含 ModelDB / DesignDB），或改匯出 .mgt 純文字檔並搭配 Result Tables → Beam Force (.csv) 匯入。`,
  };
}

// ---------------------------------------------------------------------------
// Fast Zero-Dependency XML Tree Parser for Midas Gen `.mgn` (<DBPool>)
// Works identically in Browser & Node.js; parses 1.1 MB RC_4F.mgn in ~25ms.
// ---------------------------------------------------------------------------

interface XmlNode {
  tag: string;
  text: string;
  children: XmlNode[];
}

function unescapeXml(raw: string): string {
  if (!raw.includes('&')) return raw;
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseXmlDocument(xml: string): XmlNode {
  const root: XmlNode = { tag: '#root', text: '', children: [] };
  const stack: XmlNode[] = [root];
  const len = xml.length;
  let pos = 0;

  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) {
      const tail = xml.slice(pos).trim();
      if (tail && stack.length > 0) stack[stack.length - 1].text += unescapeXml(tail);
      break;
    }

    if (lt > pos) {
      const txt = xml.slice(pos, lt);
      if (txt.trim().length > 0 && stack.length > 0) {
        stack[stack.length - 1].text += unescapeXml(txt);
      }
    }

    // Comment <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      pos = end === -1 ? len : end + 3;
      continue;
    }
    // Processing instruction <? ... ?>
    if (xml.charCodeAt(lt + 1) === 63) {
      const end = xml.indexOf('?>', lt + 2);
      pos = end === -1 ? len : end + 2;
      continue;
    }
    // CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      const data = end === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      if (stack.length > 0) stack[stack.length - 1].text += data;
      pos = end === -1 ? len : end + 3;
      continue;
    }
    // DOCTYPE <! ... >
    if (xml.charCodeAt(lt + 1) === 33) {
      const end = xml.indexOf('>', lt + 2);
      pos = end === -1 ? len : end + 1;
      continue;
    }

    // Find tag closing '>' safely skipping quoted attribute strings
    let gt = lt + 1;
    let inQuote = 0;
    while (gt < len) {
      const ch = xml.charCodeAt(gt);
      if (inQuote) {
        if (ch === inQuote) inQuote = 0;
      } else if (ch === 34 || ch === 39) {
        inQuote = ch;
      } else if (ch === 62) {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    // Closing tag </Tag>
    if (xml.charCodeAt(lt + 1) === 47) {
      const closeTag = xml.slice(lt + 2, gt).trim();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      pos = gt + 1;
      continue;
    }

    const selfClosing = xml.charCodeAt(gt - 1) === 47;
    const rawInside = xml.slice(lt + 1, selfClosing ? gt - 1 : gt);
    let tagEnd = 0;
    while (tagEnd < rawInside.length) {
      const c = rawInside.charCodeAt(tagEnd);
      if (c <= 32) break;
      tagEnd++;
    }
    const tagName = rawInside.slice(0, tagEnd);

    const node: XmlNode = { tag: tagName, text: '', children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
    pos = gt + 1;
  }

  return root.children[0] || root;
}

function xmlFind(parent: XmlNode | undefined, path: string): XmlNode | undefined {
  if (!parent) return undefined;
  const parts = path.split('/');
  let cur: XmlNode | undefined = parent;
  for (const part of parts) {
    if (!cur) return undefined;
    cur = cur.children.find((c) => c.tag === part);
  }
  return cur;
}

function xmlFindAll(parent: XmlNode | undefined, path: string): XmlNode[] {
  if (!parent) return [];
  const parts = path.split('/');
  let current: XmlNode[] = [parent];
  for (const part of parts) {
    const next: XmlNode[] = [];
    for (const node of current) {
      for (const ch of node.children) {
        if (ch.tag === part) next.push(ch);
      }
    }
    current = next;
    if (current.length === 0) break;
  }
  return current;
}

function xmlText(parent: XmlNode | undefined, path: string, def = ''): string {
  const node = xmlFind(parent, path);
  return node ? node.text.trim() : def;
}

function xmlInt(parent: XmlNode | undefined, path: string, def = 0): number {
  const raw = xmlText(parent, path, '');
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

function xmlFloat(parent: XmlNode | undefined, path: string, def = 0): number {
  const raw = xmlText(parent, path, '');
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? n : def;
}

function xmlOptFloat(parent: XmlNode | undefined, path: string): number | undefined {
  const raw = xmlText(parent, path, '');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

// ---------------------------------------------------------------------------
// MGN XML Reader — Exact Index Structure from cdogkuro/Gen_Post
// ---------------------------------------------------------------------------

class MgnXmlReader {
  readonly root: XmlNode;
  readonly encoding: string;
  readonly databases = new Map<string, XmlNode>();
  readonly tables = new Map<string, Map<string, XmlNode>>();

  constructor(root: XmlNode, encoding: string) {
    this.root = root;
    this.encoding = encoding;
    this.buildIndex();
  }

  static fromBytes(bytes: ArrayBuffer): MgnXmlReader {
    const { text, encoding } = decodeMidasText(bytes);
    const root = parseXmlDocument(text);
    if (root.tag !== 'DBPool') {
      throw new Error(`此 XML 檔根節點為 <${root.tag}>，非 Midas Gen 標準 <DBPool> 結構。`);
    }
    return new MgnXmlReader(root, encoding);
  }

  private buildIndex(): void {
    const topPairs = xmlFind(this.root, 'Pairs');
    const pairNodes = topPairs ? xmlFindAll(topPairs, 'Pair') : [];
    for (const pair of pairNodes) {
      const dbName = xmlText(pair, 'Key');
      const dbVal = xmlFind(pair, 'Value');
      if (!dbName || !dbVal) continue;
      this.databases.set(dbName, dbVal);

      const tblMap = new Map<string, XmlNode>();
      const dbPairs = xmlFind(dbVal, 'Pairs');
      if (dbPairs) {
        for (const tp of xmlFindAll(dbPairs, 'Pair')) {
          const tblName = xmlText(tp, 'Key');
          const tblVal = xmlFind(tp, 'Value');
          if (tblName && tblVal) {
            tblMap.set(tblName, tblVal);
          }
        }
      }
      this.tables.set(dbName, tblMap);
    }
  }

  getTableRecordCount(dbName: string, tableName: string): number {
    const tbl = this.tables.get(dbName)?.get(tableName);
    if (!tbl) return 0;
    const pairs = xmlFind(tbl, 'Pairs');
    return pairs ? xmlFindAll(pairs, 'Pair').length : 0;
  }

  iterRecords(dbName: string, tableName: string): Array<{ id: number; value: XmlNode }> {
    const tbl = this.tables.get(dbName)?.get(tableName);
    if (!tbl) return [];
    const pairs = xmlFind(tbl, 'Pairs');
    if (!pairs) return [];
    const out: Array<{ id: number; value: XmlNode }> = [];
    for (const pair of xmlFindAll(pairs, 'Pair')) {
      const keyNode = xmlFind(pair, 'Key');
      const keyStr =
        xmlText(pair, 'Key/Value') ||
        xmlText(pair, 'Key') ||
        (keyNode?.children[0] ? xmlText(keyNode.children[0], 'Value') || keyNode.children[0].text.trim() : '');
      const val = xmlFind(pair, 'Value');
      if (!keyStr || !val) continue;
      const id = parseInt(keyStr, 10);
      if (Number.isNaN(id)) continue;
      out.push({ id, value: val });
    }
    return out;
  }

  listTableStats(): MidasTableStat[] {
    const stats: MidasTableStat[] = [];
    for (const [dbName, tblMap] of this.tables.entries()) {
      for (const tblName of tblMap.keys()) {
        stats.push({
          database: dbName,
          tableName: tblName,
          recordCount: this.getTableRecordCount(dbName, tblName),
        });
      }
    }
    return stats;
  }
}

// ---------------------------------------------------------------------------
const STANDARD_TW_FC_GRADES = [140, 175, 210, 245, 280, 315, 350, 420, 490, 560, 630, 700];

/** Convert concrete f'c (MPa) to kgf/cm², snapping within ±3 kgf/cm² of standard Taiwan grades. */
export function normalizeConcreteFcKgfCm2(fcMpa: number): number {
  const raw = fcMpa * 10.19716;
  for (const std of STANDARD_TW_FC_GRADES) {
    if (Math.abs(raw - std) <= 3.5) return std;
  }
  return Math.max(140, Math.round(raw));
}

/**
 * Parse nominal rebar yield strength fy / fys (kgf/cm²) from a Midas Gen rebar material grade string
 * (e.g. CNS 560 SD280/SD280W -> 2800, SD420/SD420W -> 4200, SD490 -> 4900, SD550 -> 5500,
 * KS/JIS SD300/SD400/SD500/SD600, ASTM Grade40/Grade60/Grade75/Grade80).
 */
export function parseRebarGradeYieldKgfCm2(grade: string | undefined, fallback = 4200): number {
  const g = (grade || '').trim().toUpperCase();
  if (!g) return fallback;
  const sdMatch = g.match(/(?:SD|SHD|HD|HRB|SR|B)\s*(\d{3,4})/);
  if (sdMatch) {
    const v = Number(sdMatch[1]);
    if (Number.isFinite(v) && v > 0) {
      return v <= 1000 ? v * 10 : Math.round(v);
    }
  }
  const astmMatch = g.match(/(?:GRADE|GR\.?)\s*(\d{2,3})/);
  if (astmMatch) {
    const ksi = Number(astmMatch[1]);
    if (Number.isFinite(ksi) && ksi > 0) {
      if (ksi === 40) return 2800;
      if (ksi === 60) return 4200;
      if (ksi === 75) return 5250;
      if (ksi === 80) return 5600;
      return Math.round(ksi * 70.307);
    }
  }
  const numMatch = g.match(/(\d{3,4})/);
  if (numMatch) {
    const v = Number(numMatch[1]);
    if (v >= 200 && v <= 900) return v * 10;
    if (v >= 2000 && v <= 9000) return Math.round(v);
  }
  return fallback;
}

function parseDesignMaterialRecord(
  id: number,
  mv: XmlNode,
  designCode: string,
  rebarCode?: string
): MidasMaterialSummary & { matType: string } {
  const matType = (xmlText(mv, 'Type') || 'C').toUpperCase();
  const name = xmlText(mv, 'Name') || 'C280';
  const mainRebarGrade = xmlText(mv, 'MainRebarMatlName') || 'SD420W';
  const subRebarGrade = xmlText(mv, 'SubRebarMatlName') || 'SD280W';
  const rawFc = xmlOptFloat(mv, 'Data1/Design/C_fc') ?? xmlOptFloat(mv, 'Fc');
  const fcMpa = rawFc && rawFc > 0 ? (rawFc > 10000 ? rawFc / 1e6 : rawFc) : 27.46;
  const fcKgfCm2 = normalizeConcreteFcKgfCm2(fcMpa);

  const parseOptYield = (paths: string[], grade: string): number => {
    for (const p of paths) {
      const v = xmlOptFloat(mv, p);
      if (v && v > 0) {
        const mpa = v > 10000 ? v / 1e6 : v;
        return mpa < 1500 ? Math.round((mpa * 10.19716) / 10) * 10 : Math.round(mpa);
      }
    }
    return parseRebarGradeYieldKgfCm2(grade, 4200);
  };

  const fyKgfCm2 = parseOptYield(
    ['MainRebarFy', 'Data1/Design/R_fy', 'Data1/Design/Fy_main'],
    mainRebarGrade
  );
  const fysKgfCm2 = parseOptYield(
    ['SubRebarFy', 'Data1/Design/R_fys', 'Data1/Design/Fy_sub'],
    subRebarGrade
  );

  return {
    id,
    matType,
    name,
    fcMpa: Number(fcMpa.toFixed(2)),
    fcKgfCm2,
    mainRebarGrade,
    subRebarGrade,
    fyKgfCm2,
    fysKgfCm2,
    designCode,
    rebarCode,
  };
}

// Rebar Diameter & Area Helpers (CNS 560 / KS D 3504)
// ---------------------------------------------------------------------------

const CNS_BAR_AREA_BY_MM: Record<number, number> = {
  10: 0.713,
  13: 1.267,
  16: 1.986,
  19: 2.865,
  22: 3.871,
  25: 5.067,
  29: 6.469,
  32: 8.143,
  36: 10.06,
};

const IMPERIAL_NUM_TO_MM: Record<number, number> = {
  3: 10,
  4: 13,
  5: 16,
  6: 19,
  7: 22,
  8: 25,
  9: 29,
  10: 32,
  11: 36,
};

export function extractRebarDiameterMm(rebarName: string): number {
  if (!rebarName) return 0;
  const cleaned = rebarName.trim().toUpperCase();
  const dMatch = cleaned.match(/^D(\d+)/);
  if (dMatch) return parseInt(dMatch[1], 10);
  const hashMatch = cleaned.match(/^#(\d+)/);
  if (hashMatch) {
    const num = parseInt(hashMatch[1], 10);
    return IMPERIAL_NUM_TO_MM[num] || num * 3;
  }
  const anyNum = cleaned.match(/(\d+)/);
  return anyNum ? parseInt(anyNum[1], 10) : 0;
}

export function getSingleBarAreaCm2(diameterMm: number): number {
  if (diameterMm <= 0) return 0;
  if (CNS_BAR_AREA_BY_MM[diameterMm]) return CNS_BAR_AREA_BY_MM[diameterMm];
  return (Math.PI * Math.pow(diameterMm / 10, 2)) / 4;
}

function normalizeReqAsToCm2(rawVal: number | undefined): number | undefined {
  if (rawVal === undefined || rawVal <= 0) return undefined;
  // MGN stores ReqAs in m² (e.g. 0.0018 m² = 18 cm²) if < 0.5, or cm² if already larger
  return rawVal < 0.5 ? Number((rawVal * 10000).toFixed(2)) : Number(rawVal.toFixed(2));
}

// ---------------------------------------------------------------------------
// DesignDB Parsers — Exact Parity with cdogkuro/Gen_Post `design_db_parser.py`
// ---------------------------------------------------------------------------

const DEFAULT_COVER_M = 0.0635;

function parseSingleBarNode(
  barElem: XmlNode | undefined,
  defaultLayer = 1,
  minLayer = 1
): MidasBarLayer | null {
  if (!barElem) return null;
  const rebarName = xmlText(barElem, 'RebarName');
  const number = xmlInt(barElem, 'Number', 0);
  if (!rebarName || number <= 0) return null;
  const explicitLayer = xmlInt(barElem, 'Layer', 0);
  const resolvedLayer = explicitLayer > 0 ? explicitLayer : defaultLayer;
  return {
    rebarName,
    number,
    diameterMm: extractRebarDiameterMm(rebarName),
    layer: Math.max(minLayer, resolvedLayer),
  };
}

function collectBarEntriesFromContainer(container: XmlNode | undefined): XmlNode[] {
  if (!container) return [];
  const structNodes = xmlFindAll(container, 'S_REBAR_NUMBERTYPE_D');
  if (structNodes.length > 0) return structNodes;
  // Fallback: direct <RebarName>/<Number> children or alternate wrapper element names
  if (xmlText(container, 'RebarName') || xmlInt(container, 'Number', 0) > 0) {
    return [container];
  }
  return container.children.filter(
    (ch) => Boolean(xmlText(ch, 'RebarName')) && xmlInt(ch, 'Number', 0) > 0
  );
}

function parseLayeredBars(
  secElem: XmlNode | undefined,
  primaryTag: string,
  secondaryTag: string
): MidasBarLayer[] {
  if (!secElem) return [];
  const bars: MidasBarLayer[] = [];

  const primaryNodes = collectBarEntriesFromContainer(xmlFind(secElem, primaryTag));
  primaryNodes.forEach((node, idx) => {
    const parsed = parseSingleBarNode(node, idx + 1, idx + 1);
    if (parsed) bars.push(parsed);
  });

  const secondaryNodes = collectBarEntriesFromContainer(xmlFind(secElem, secondaryTag));
  secondaryNodes.forEach((node, idx) => {
    const parsed = parseSingleBarNode(node, idx + 2, idx + 2);
    if (parsed) bars.push(parsed);
  });

  return bars;
}

function parseStirrupNode(stirrupElem: XmlNode | undefined): MidasStirrupInfo | undefined {
  if (!stirrupElem) return undefined;
  const rebarName = xmlText(stirrupElem, 'RebarName');
  const number = xmlInt(stirrupElem, 'Number', 0);
  const spaceM = xmlFloat(stirrupElem, 'Space', 0);
  if (!rebarName && number <= 0 && spaceM <= 0) return undefined;
  const spacingCm = spaceM > 0 ? Number((spaceM > 5 ? spaceM : spaceM * 100).toFixed(1)) : 15;
  return {
    rebarName: rebarName || 'D10',
    number: Math.max(number, 2),
    spacingCm,
    diameterMm: extractRebarDiameterMm(rebarName || 'D10'),
  };
}

function parseBeamSectionNode(secElem: XmlNode | undefined): MidasBeamSectionRebar {
  let topCornerBars = parseLayeredBars(secElem, 'TopCornerBar', 'TopCornerBar2');
  const topMiddleBars = parseLayeredBars(secElem, 'TopMiddleBar', 'TopMiddleBar2');
  if (topCornerBars.length === 0 && topMiddleBars.length === 0) {
    topCornerBars = parseLayeredBars(secElem, 'TopBar', 'TopBar2');
  }
  let bottomBars = parseLayeredBars(secElem, 'BottomBar', 'BottomBar2');
  if (bottomBars.length === 0) {
    bottomBars = parseLayeredBars(secElem, 'BotBar', 'BotBar2');
  }

  const sideNode = xmlFind(secElem, 'SideBar');
  const sideParsed = parseSingleBarNode(sideNode, 1);

  return {
    topCornerBars,
    topMiddleBars,
    bottomBars,
    sideBar: sideParsed
      ? {
          rebarName: sideParsed.rebarName,
          number: sideParsed.number,
          diameterMm: sideParsed.diameterMm,
        }
      : undefined,
    mainStirrup: parseStirrupNode(xmlFind(secElem, 'StirrupBar')),
    secondaryStirrup: parseStirrupNode(xmlFind(secElem, 'StirrupBar2')),
    reqAsTopCornerCm2: normalizeReqAsToCm2(xmlOptFloat(secElem, 'ReqAsTopCorner')),
    reqAsTopMiddleCm2: normalizeReqAsToCm2(xmlOptFloat(secElem, 'ReqAsTopMiddle')),
    reqAsBottomCm2: normalizeReqAsToCm2(
      xmlOptFloat(secElem, 'ReqAsBottom') ?? xmlOptFloat(secElem, 'ReqBottomAs')
    ),
    reqAsTorsionCm2: normalizeReqAsToCm2(xmlOptFloat(secElem, 'ReqAsTorsion')),
    reqAsStirrupCm2: normalizeReqAsToCm2(
      xmlOptFloat(secElem, 'ReqAsStirrup') ?? xmlOptFloat(secElem, 'ReqStirrupAs')
    ),
  };
}

function summarizeBeamSectionTop(sec: MidasBeamSectionRebar): { count: number; name: string } {
  const all = [...sec.topCornerBars, ...sec.topMiddleBars];
  const count = all.reduce((s, b) => s + b.number, 0);
  const name = all[0]?.rebarName || 'D19';
  return { count, name };
}

function summarizeBeamSectionBot(sec: MidasBeamSectionRebar): { count: number; name: string } {
  const count = sec.bottomBars.reduce((s, b) => s + b.number, 0);
  const name = sec.bottomBars[0]?.rebarName || 'D19';
  return { count, name };
}

function parseBeamRebarRecord(memberId: number, val: XmlNode): MidasBeamRebarDesign {
  const topCovM = xmlOptFloat(val, 'TopCovering') ?? DEFAULT_COVER_M;
  const botCovM = xmlOptFloat(val, 'BottomCovering') ?? DEFAULT_COVER_M;
  const sideCovM = xmlOptFloat(val, 'SideCovering') ?? DEFAULT_COVER_M;

  const iSection = parseBeamSectionNode(xmlFind(val, 'ISection'));
  const mSection = parseBeamSectionNode(xmlFind(val, 'MSection'));
  const jSection = parseBeamSectionNode(xmlFind(val, 'JSection'));

  const endTop = summarizeBeamSectionTop(iSection);
  const midBot = summarizeBeamSectionBot(mSection);
  const stEnd = iSection.mainStirrup;
  const stMid = mSection.mainStirrup;
  const stStr = stEnd
    ? `${stEnd.number}-${stEnd.rebarName}@${stEnd.spacingCm}${
        stMid && stMid.spacingCm !== stEnd.spacingCm ? `/${stMid.spacingCm}` : ''
      }cm`
    : '';

  return {
    kind: 'beam',
    memberId,
    coverTopCm: Number((topCovM * 100).toFixed(2)),
    coverBottomCm: Number((botCovM * 100).toFixed(2)),
    coverSideCm: Number((sideCovM * 100).toFixed(2)),
    iSection,
    mSection,
    jSection,
    summaryText: `上 ${endTop.count}-${endTop.name} / 下 ${midBot.count}-${midBot.name}${
      stStr ? ` · 箍筋 ${stStr}` : ''
    }`,
  };
}

function parseColumnRebarRecord(memberId: number, val: XmlNode): MidasColumnRebarDesign {
  const covM = xmlOptFloat(val, 'Covering') ?? DEFAULT_COVER_M;
  const cornerNode = parseSingleBarNode(xmlFind(val, 'CornerBar'), 1);
  const majNode = parseSingleBarNode(xmlFind(val, 'MidMajorAxisBar'), 1);
  const minNode = parseSingleBarNode(xmlFind(val, 'MidMinorAxisBar'), 1);

  const cornerBar = cornerNode
    ? { rebarName: cornerNode.rebarName, number: cornerNode.number, diameterMm: cornerNode.diameterMm }
    : { rebarName: 'D22', number: 4, diameterMm: 22 };
  const midMajorAxisBar = majNode
    ? { rebarName: majNode.rebarName, number: majNode.number, diameterMm: majNode.diameterMm }
    : { rebarName: cornerBar.rebarName, number: 0, diameterMm: cornerBar.diameterMm };
  const midMinorAxisBar = minNode
    ? { rebarName: minNode.rebarName, number: minNode.number, diameterMm: minNode.diameterMm }
    : { rebarName: cornerBar.rebarName, number: 0, diameterMm: cornerBar.diameterMm };

  const majorStirrup = parseStirrupNode(xmlFind(val, 'MajorStirrupBar'));
  const minorStirrup = parseStirrupNode(xmlFind(val, 'MinorStirrupBar'));
  const majorStirrupMid = parseStirrupNode(xmlFind(val, 'MajorStirrupBarM'));
  const minorStirrupMid = parseStirrupNode(xmlFind(val, 'MinorStirrupBarM'));

  const lcrIM = xmlOptFloat(val, 'LcrEndI');
  const lcrJM = xmlOptFloat(val, 'LcrEndJ');

  const totalBars = cornerBar.number + midMajorAxisBar.number + midMinorAxisBar.number;
  const stEnd = majorStirrup || minorStirrup;
  const stMid = majorStirrupMid || minorStirrupMid;
  const stStr = stEnd
    ? `${stEnd.number}-${stEnd.rebarName}@${stEnd.spacingCm}${
        stMid && stMid.spacingCm !== stEnd.spacingCm ? `/${stMid.spacingCm}` : ''
      }cm`
    : '';

  return {
    kind: 'column',
    memberId,
    coverCm: Number((covM * 100).toFixed(2)),
    cornerBar,
    midMajorAxisBar,
    midMinorAxisBar,
    majorStirrup,
    minorStirrup,
    majorStirrupMid,
    minorStirrupMid,
    lcrEndICm: lcrIM && lcrIM > 0 ? Number((lcrIM * 100).toFixed(1)) : undefined,
    lcrEndJCm: lcrJM && lcrJM > 0 ? Number((lcrJM * 100).toFixed(1)) : undefined,
    reqCornerAsCm2: normalizeReqAsToCm2(xmlOptFloat(val, 'ReqCornerAs')),
    reqMajorAxisAsCm2: normalizeReqAsToCm2(xmlOptFloat(val, 'ReqMajorAxisAs')),
    reqMinorAxisAsCm2: normalizeReqAsToCm2(xmlOptFloat(val, 'ReqMinorAxisAs')),
    reqStirrupAsCm2: normalizeReqAsToCm2(xmlOptFloat(val, 'ReqStirrupAs')),
    summaryText: `主筋 ${totalBars}-${cornerBar.rebarName}${stStr ? ` · 箍筋 ${stStr}` : ''}`,
  };
}

// ---------------------------------------------------------------------------
// Inspect Midas Gen (.mgn XML or .mgt text)
// ---------------------------------------------------------------------------

export function inspectMidasFile(bytes: ArrayBuffer, fileName: string): MidasInspection {
  const probe = probeMidasFile(bytes, fileName);

  if (probe.kind === 'mgn-xml') {
    const reader = MgnXmlReader.fromBytes(bytes);

    let projectName: string | undefined;
    const projRecs = reader.iterRecords('ModelDB', 'ProjectInfoTable');
    if (projRecs.length > 0) {
      const pn = xmlText(projRecs[0].value, 'ProjectName') || xmlText(projRecs[0].value, 'JobTitle');
      if (pn) projectName = pn;
    }

    let designCode: string | undefined;
    let rebarCode: string | undefined;
    const codeRecs = reader.iterRecords('DesignDB', 'DesignCodeTable');
    if (codeRecs.length > 0) {
      designCode = xmlText(codeRecs[0].value, 'DesignRCCode') || undefined;
      rebarCode = xmlText(codeRecs[0].value, 'RebarMaterialCode') || undefined;
    }

    let materialSummary: string | undefined;
    const matRecs = reader.iterRecords('ModelDB', 'DesignMaterialTable');
    if (matRecs.length > 0) {
      const parsedMats = matRecs
        .map((r) => parseDesignMaterialRecord(r.id, r.value, designCode || 'TWN-USD112', rebarCode))
        .filter((m) => m.matType === 'C' || m.fcMpa > 0);
      if (parsedMats.length > 0) {
        const fcDesc = parsedMats
          .map((m) => `${m.name}(f'c=${m.fcKgfCm2})`)
          .join(' / ');
        const fyList = Array.from(new Set(parsedMats.map((m) => `${m.mainRebarGrade}(${m.fyKgfCm2})`))).join('/');
        const fysList = Array.from(new Set(parsedMats.map((m) => `${m.subRebarGrade}(${m.fysKgfCm2})`))).join('/');
        materialSummary = `${fcDesc} · 主筋 fy=${fyList} · 箍筋 fys=${fysList} kgf/cm²`;
      }
    }

    return {
      fileName,
      fileSizeBytes: bytes.byteLength,
      fileFormat: 'mgn-xml',
      encoding: reader.encoding,
      projectName,
      designCode,
      rebarCode,
      materialSummary,
      detectedUnits: 'kN_m',
      detectedUnitNote: 'Midas Gen .mgn XML 內部標準幾何單位為公尺 (m)、應力為 Pa (自動換算 kN, m, kgf/cm²)',
      nodeCount: reader.getTableRecordCount('ModelDB', 'NodeTable'),
      elementCount: reader.getTableRecordCount('ModelDB', 'ElementTable'),
      beamMemberCount: reader.getTableRecordCount('ModelDB', 'BeamMemberTable'),
      columnMemberCount: reader.getTableRecordCount('ModelDB', 'ColumnMemberTable'),
      wallCount: reader.getTableRecordCount('ModelDB', 'WallMemberTable'),
      storyCount: reader.getTableRecordCount('ModelDB', 'FloorTable'),
      sectionCount: reader.getTableRecordCount('ModelDB', 'SectionTable'),
      beamRebarDesignCount: reader.getTableRecordCount('DesignDB', 'RcDesignBeamTable'),
      columnRebarDesignCount: reader.getTableRecordCount('DesignDB', 'RcDesignColumnTable'),
      beamSectRebarDesignCount: reader.getTableRecordCount('DesignDB', 'RcDesignBeamSectTable'),
      columnSectRebarDesignCount: reader.getTableRecordCount('DesignDB', 'RcDesignColumnSectTable'),
      tables: reader.listTableStats(),
    };
  }

  // Fallback: .mgt / .mct text file inspection
  const { text, encoding } = decodeMidasText(bytes);
  const blocks = parseMgtBlocks(text);
  const { unitSystem, note } = detectMgtUnits(blocks.get('UNIT') || []);

  let beamElemCount = 0;
  let wallCount = 0;
  for (const line of blocks.get('ELEMENT') || []) {
    const cols = splitCsvRow(line);
    const kind = (cols[1] || '').toUpperCase();
    if (kind === 'WALL' || kind === 'PLATE') wallCount++;
    else if (cols.length >= 6) beamElemCount++;
  }

  const tables: MidasTableStat[] = [];
  for (const [k, lines] of blocks.entries()) {
    tables.push({ database: 'MGT', tableName: `*${k}`, recordCount: lines.length });
  }

  return {
    fileName,
    fileSizeBytes: bytes.byteLength,
    fileFormat: 'mgt-text',
    encoding,
    detectedUnits: unitSystem,
    detectedUnitNote: note,
    nodeCount: (blocks.get('NODE') || []).length,
    elementCount: beamElemCount + wallCount,
    beamMemberCount: beamElemCount,
    columnMemberCount: 0,
    wallCount,
    storyCount: (blocks.get('STORY') || []).length,
    sectionCount: (blocks.get('SECTION') || []).length,
    beamRebarDesignCount: 0,
    columnRebarDesignCount: 0,
    tables,
  };
}

// ---------------------------------------------------------------------------
// Full MGN XML -> StructuralModel Conversion
// ---------------------------------------------------------------------------

function inferStoryNameForZ(z: number, stories: StoryDef[]): string {
  if (stories.length === 0) return '1F';
  let best = stories[0];
  let bestDist = Math.abs(z - best.elevation);
  for (const st of stories) {
    const d = Math.abs(z - st.elevation);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return best.name;
}

function estimateMidasRebarIntensity(
  frame: FrameDef,
  rebar: MidasMemberRebarDesign | undefined
): { rho: number; dcPreview: number; note: string } {
  const bCm = Math.max(frame.width * 100, 25);
  const hCm = Math.max(frame.depth * 100, 35);
  const ag = bCm * hCm;

  if (!rebar) {
    return { rho: 0, dcPreview: 0.25, note: 'Midas Gen 幾何模型（尚未附加內力表或配筋設計）' };
  }

  if (rebar.kind === 'beam') {
    const dCm = Math.max(hCm - rebar.coverTopCm, hCm * 0.82);
    const calcSecAs = (sec: MidasBeamSectionRebar) => {
      const topAs = [...sec.topCornerBars, ...sec.topMiddleBars].reduce(
        (s, b) => s + b.number * getSingleBarAreaCm2(b.diameterMm),
        0
      );
      const botAs = sec.bottomBars.reduce(
        (s, b) => s + b.number * getSingleBarAreaCm2(b.diameterMm),
        0
      );
      return Math.max(topAs, botAs);
    };
    const maxAs = Math.max(
      calcSecAs(rebar.iSection),
      calcSecAs(rebar.mSection),
      calcSecAs(rebar.jSection)
    );
    const rho = maxAs / Math.max(bCm * dCm, 1);
    // Map typical beam rebar ratio 0.3%..2.5% to visual utilization 0.25..0.95
    const dcPreview = Number(Math.min(0.98, Math.max(0.2, rho / 0.022)).toFixed(3));
    return {
      rho,
      dcPreview,
      note: `Midas .mgn 配筋：${rebar.summaryText} (ρ=${(rho * 100).toFixed(2)}%)`,
    };
  }

  // Column
  const ast =
    rebar.cornerBar.number * getSingleBarAreaCm2(rebar.cornerBar.diameterMm) +
    rebar.midMajorAxisBar.number * getSingleBarAreaCm2(rebar.midMajorAxisBar.diameterMm) +
    rebar.midMinorAxisBar.number * getSingleBarAreaCm2(rebar.midMinorAxisBar.diameterMm);
  const rhoG = ast / Math.max(ag, 1);
  // Map typical column rho_g 1%..4% to visual utilization 0.30..0.95
  const dcPreview = Number(Math.min(0.98, Math.max(0.25, rhoG / 0.035)).toFixed(3));
  return {
    rho: rhoG,
    dcPreview,
    note: `Midas .mgn 配筋：${rebar.summaryText} (ρg=${(rhoG * 100).toFixed(2)}%)`,
  };
}

export function parseMidasFileToModel(
  bytes: ArrayBuffer,
  fileName: string,
  unitSystem: EtabsUnitSystem = 'kN_m',
  resultOverlay?: { text: string; fileName: string; unitSystem?: EtabsUnitSystem }
): { model: StructuralModel; diagnostics: MidasParseDiagnostics } {
  const probe = probeMidasFile(bytes, fileName);
  if (probe.kind === 'mgt-text') {
    return parseMgtTextToModel(bytes, fileName, unitSystem, resultOverlay);
  }
  if (probe.kind !== 'mgn-xml') {
    throw new Error(
      probe.kind === 'proprietary-binary'
        ? probe.guidance
        : '檔案非標準 Midas Gen (.mgn XML 或 .mgt 純文字) 格式。'
    );
  }

  const reader = MgnXmlReader.fromBytes(bytes);
  const warnings: string[] = [];

  // 1. Project Info & Design Codes
  let projectTitle = fileName.replace(/\.mgn$/i, '');
  const projRecs = reader.iterRecords('ModelDB', 'ProjectInfoTable');
  if (projRecs.length > 0) {
    const pn = xmlText(projRecs[0].value, 'ProjectName') || xmlText(projRecs[0].value, 'JobTitle');
    if (pn) projectTitle = pn;
  }

  let designCode = 'TWN-USD112';
  let rebarCode = 'CNS560(RC)';
  const codeRecs = reader.iterRecords('DesignDB', 'DesignCodeTable');
  if (codeRecs.length > 0) {
    designCode = xmlText(codeRecs[0].value, 'DesignRCCode') || designCode;
    rebarCode = xmlText(codeRecs[0].value, 'RebarMaterialCode') || rebarCode;
  }

  // 2. Materials (DesignMaterialTable — preserve ALL concrete materials & exact f'c / fy / fys)
  const materialMap = new Map<number, MidasMaterialSummary>();
  const concreteMaterials: MidasMaterialSummary[] = [];
  for (const { id, value } of reader.iterRecords('ModelDB', 'DesignMaterialTable')) {
    const parsedMat = parseDesignMaterialRecord(id, value, designCode, rebarCode);
    const { matType, ...matSummary } = parsedMat;
    materialMap.set(id, matSummary);
    if (matType === 'C' || matSummary.fcKgfCm2 > 0) {
      concreteMaterials.push(matSummary);
    }
  }
  const matUsageCount = new Map<number, number>();

  // 3. Sections (SectionTable)
  // Midas Gen SB convention: Size[0] = H (depth m), Size[1] = B (width m)
  interface RawSect {
    name: string;
    shape: string;
    width: number;
    depth: number;
  }
  const sectionMap = new Map<number, RawSect>();
  for (const { id, value } of reader.iterRecords('ModelDB', 'SectionTable')) {
    const name = xmlText(value, 'SName') || `SEC_${id}`;
    const shape = xmlText(value, 'Shape').toUpperCase() || 'SB';
    const sizeNodes = xmlFindAll(value, 'SectI/Size/double');
    const dims = sizeNodes.map((n) => parseFloat(n.text.trim())).filter((n) => Number.isFinite(n));

    let width = 0.4;
    let depth = 0.6;
    if (shape === 'SR' && dims.length >= 1 && dims[0] > 0) {
      width = dims[0];
      depth = dims[0];
    } else if (dims.length >= 2 && dims[0] > 0 && dims[1] > 0) {
      depth = dims[0]; // Size[0] = H
      width = dims[1]; // Size[1] = B
    } else if (dims.length >= 1 && dims[0] > 0) {
      width = dims[0];
      depth = dims[0];
    }
    sectionMap.set(id, { name, shape, width, depth });
  }

  // 4. Floors (FloorTable)
  const floorById = new Map<number, { name: string; elevation: number }>();
  const rawFloors: Array<{ id: number; name: string; elevation: number }> = [];
  for (const { id, value } of reader.iterRecords('ModelDB', 'FloorTable')) {
    const name = xmlText(value, 'StoryName') || xmlText(value, 'Name') || `F${id}`;
    const elevation = xmlOptFloat(value, 'StoryLevel') ?? xmlFloat(value, 'Height', 0);
    floorById.set(id, { name, elevation });
    rawFloors.push({ id, name, elevation });
  }
  rawFloors.sort((a, b) => a.elevation - b.elevation);

  // 5. Nodes (NodeTable)
  const rawNodes: Array<{ id: number; x: number; y: number; z: number; floorKey: number }> = [];
  let minZ = Infinity;
  for (const { id, value } of reader.iterRecords('ModelDB', 'NodeTable')) {
    const x = xmlFloat(value, 'X', 0);
    const y = xmlFloat(value, 'Y', 0);
    const z = xmlFloat(value, 'Z', 0);
    const floorKey = xmlInt(value, 'FloorKey', 0);
    if (z < minZ) minZ = z;
    rawNodes.push({ id, x, y, z, floorKey });
  }

  if (rawNodes.length === 0) {
    throw new Error('此 .mgn 檔案的 ModelDB.NodeTable 中未包含任何節點座標。');
  }

  // Build StoryDef[] (auto-derive from unique node Z levels if FloorTable is empty)
  let stories: StoryDef[] = [];
  if (rawFloors.length > 0) {
    stories = rawFloors.map((fl, idx) => {
      const prevElev = idx > 0 ? rawFloors[idx - 1].elevation : fl.elevation;
      const nextElev = idx + 1 < rawFloors.length ? rawFloors[idx + 1].elevation : fl.elevation + 3.6;
      const height = idx > 0 ? Math.max(0.5, fl.elevation - prevElev) : Math.max(0.5, nextElev - fl.elevation);
      return {
        name: fl.name,
        elevation: Number(fl.elevation.toFixed(3)),
        height: Number(height.toFixed(3)),
      };
    });
  } else {
    const zLevels = Array.from(new Set(rawNodes.map((n) => Number(n.z.toFixed(2))))).sort((a, b) => a - b);
    stories = zLevels.map((z, idx) => ({
      name: idx === 0 ? 'BASE' : `${idx}F`,
      elevation: z,
      height: idx > 0 ? Math.max(0.5, Number((z - zLevels[idx - 1]).toFixed(2))) : 3.6,
    }));
  }

  const nodeMap = new Map<string, NodeDef>();
  const nodes: NodeDef[] = rawNodes.map((rn) => {
    const fl = floorById.get(rn.floorKey);
    const story = fl ? fl.name : inferStoryNameForZ(rn.z, stories);
    const def: NodeDef = {
      id: String(rn.id),
      x: Number(rn.x.toFixed(4)),
      y: Number(rn.y.toFixed(4)),
      z: Number(rn.z.toFixed(4)),
      story,
      isSupport: Math.abs(rn.z - minZ) < 0.05,
    };
    nodeMap.set(def.id, def);
    return def;
  });

  // 6. Member Tables (Beam / Column / Brace / Wall) -> elementId -> { memberId, memberType }
  const elemToMember = new Map<number, { memberId: number; type: MemberType | 'wall' }>();
  const memberSpecs: Array<[string, MemberType | 'wall']> = [
    ['BeamMemberTable', 'beam'],
    ['ColumnMemberTable', 'column'],
    ['BraceMemberTable', 'brace'],
    ['WallMemberTable', 'wall'],
  ];
  for (const [tableName, mType] of memberSpecs) {
    for (const { id: memberId, value } of reader.iterRecords('ModelDB', tableName)) {
      let elemKeyNodes = xmlFindAll(value, 'ElementKeys/S_Element_K/Value');
      if (elemKeyNodes.length === 0) {
        const keysContainer = xmlFind(value, 'ElementKeys') || xmlFind(value, 'ElemKeys');
        if (keysContainer) {
          elemKeyNodes = keysContainer.children.map((ch) => xmlFind(ch, 'Value') || ch);
        }
      }
      const eids = elemKeyNodes
        .map((n) => parseInt(n.text.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (eids.length === 0) eids.push(memberId);
      for (const eid of eids) {
        elemToMember.set(eid, { memberId, type: mType });
      }
    }
  }

  // 7. DesignDB Rebar Tables (RcDesignBeamTable, RcDesignColumnTable, + Section fallbacks)
  const beamRebarByMember = new Map<number, MidasBeamRebarDesign>();
  for (const { id: memberId, value } of reader.iterRecords('DesignDB', 'RcDesignBeamTable')) {
    beamRebarByMember.set(memberId, parseBeamRebarRecord(memberId, value));
  }
  const colRebarByMember = new Map<number, MidasColumnRebarDesign>();
  for (const { id: memberId, value } of reader.iterRecords('DesignDB', 'RcDesignColumnTable')) {
    colRebarByMember.set(memberId, parseColumnRebarRecord(memberId, value));
  }
  const beamRebarBySection = new Map<number, MidasBeamRebarDesign>();
  for (const { id: sectId, value } of reader.iterRecords('DesignDB', 'RcDesignBeamSectTable')) {
    beamRebarBySection.set(sectId, parseBeamRebarRecord(sectId, value));
  }
  const colRebarBySection = new Map<number, MidasColumnRebarDesign>();
  for (const { id: sectId, value } of reader.iterRecords('DesignDB', 'RcDesignColumnSectTable')) {
    colRebarBySection.set(sectId, parseColumnRebarRecord(sectId, value));
  }

  // 8. Elements (ElementTable) -> FrameDef[] & WallDef[] & separated Property/Member Midas rebar maps
  const frames: FrameDef[] = [];
  const walls: WallDef[] = [];
  const midasRebarByFrame: Record<string, MidasMemberRebarDesign> = {};
  const midasRebarByProperty: Record<string, MidasMemberRebarDesign> = {};
  const midasRebarByMember: Record<string, MidasMemberRebarDesign> = {};
  let rebarMatchedFrames = 0;
  let propertyRebarMatchedFrames = 0;
  let memberRebarMatchedFrames = 0;

  const extractElementBetaAngleDeg = (elemNode: XmlNode): number => {
    const directPaths = [
      'Angle',
      'BetaAngle',
      'Beta',
      'dAngle',
      'AngleBeta',
      'ElemAngle',
      'LocalAngle',
      'Angle/Value',
      'BetaAngle/Value',
      'Beta/Value',
      'dAngle/Value',
      'AngleBeta/Value',
    ];
    for (const p of directPaths) {
      const v = xmlOptFloat(elemNode, p);
      if (v !== undefined && Number.isFinite(v)) return v;
    }
    for (const ch of elemNode.children) {
      if (/^(?:d)?(?:beta)?angle(?:beta)?$/i.test(ch.tag) || /^beta$/i.test(ch.tag)) {
        const direct = parseFloat(ch.text.trim());
        if (Number.isFinite(direct)) return direct;
        const innerVal = xmlOptFloat(ch, 'Value');
        if (innerVal !== undefined && Number.isFinite(innerVal)) return innerVal;
      }
    }
    return 0;
  };

  for (const { id: elemId, value } of reader.iterRecords('ModelDB', 'ElementTable')) {
    const matId = xmlInt(value, 'MaterialKey/Value', 1);
    const sectId = xmlInt(value, 'SectionKey/Value', 1);
    const rawBetaAngle = extractElementBetaAngleDeg(value);
    const betaAngleDeg = Number.isFinite(rawBetaAngle) ? Number(rawBetaAngle.toFixed(3)) : 0;
    const nodeVals = xmlFindAll(value, 'NodeKey/S_Node_K/Value')
      .map((n) => parseInt(n.text.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);

    if (nodeVals.length < 2) continue;

    const memberInfo = elemToMember.get(elemId);
    const sect = sectionMap.get(sectId);
    const mat = materialMap.get(matId) || concreteMaterials[0] || materialMap.values().next().value;

    // 3 or 4 nodes -> shear wall panel
    if (nodeVals.length >= 3 || memberInfo?.type === 'wall') {
      const cornerIds = nodeVals.slice(0, 4).map(String).filter((nid) => nodeMap.has(nid));
      if (cornerIds.length >= 3) {
        const avgZ =
          cornerIds.reduce((s, nid) => s + (nodeMap.get(nid)?.z ?? 0), 0) / cornerIds.length;
        walls.push({
          id: `W${elemId}`,
          label: `W${elemId}`,
          story: inferStoryNameForZ(avgZ, stories),
          nodeIds: cornerIds,
          thickness: sect ? Math.min(sect.width, sect.depth) : 0.25,
        });
      }
      continue;
    }

    const nI = nodeMap.get(String(nodeVals[0]));
    const nJ = nodeMap.get(String(nodeVals[1]));
    if (!nI || !nJ) continue;

    const dx = nJ.x - nI.x;
    const dy = nJ.y - nI.y;
    const dz = nJ.z - nI.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-4) continue;

    let mType: MemberType;
    if (memberInfo) {
      mType = memberInfo.type;
    } else {
      const dxy = Math.hypot(dx, dy);
      const upperSect = (sect?.name || '').toUpperCase();
      if (upperSect.startsWith('C') || (Math.abs(dz) > 0.1 && dxy < 0.05)) {
        mType = 'column';
      } else if (Math.abs(dz) > 0.1 && dxy > 0.1 && Math.abs(dz) / length > 0.25) {
        mType = 'brace';
      } else {
        mType = 'beam';
      }
    }

    const botZ = Math.min(nI.z, nJ.z);
    const topZ = Math.max(nI.z, nJ.z);
    const story =
      mType === 'column' || mType === 'brace'
        ? inferColumnStoryName(botZ, topZ, stories)
        : inferStoryNameForZ(topZ, stories);
    const prefix = mType === 'column' ? 'C' : mType === 'brace' ? 'BR' : 'B';
    const frameId = String(elemId);
    const memberIdNum = memberInfo?.memberId ?? elemId;
    const sectLabel = sect
      ? `${sect.name} (${Math.round(sect.width * 100)}×${Math.round(sect.depth * 100)})`
      : mType === 'column'
        ? 'C60×60'
        : 'B40×65';

    if (mat && mat.id !== undefined) {
      matUsageCount.set(mat.id, (matUsageCount.get(mat.id) || 0) + 1);
    }

    const frame: FrameDef = {
      id: frameId,
      label: sect?.name ? `${sect.name}-${elemId}` : `${prefix}${elemId}`,
      memberId: String(memberIdNum),
      type: mType,
      story,
      nodeI: nI.id,
      nodeJ: nJ.id,
      section: sectLabel,
      material: mat ? `${mat.name} / ${mat.mainRebarGrade}` : 'RC',
      fcKgfCm2: mat?.fcKgfCm2,
      fyKgfCm2: mat?.fyKgfCm2,
      fysKgfCm2: mat?.fysKgfCm2,
      width: sect?.width ?? (mType === 'column' ? 0.6 : 0.4),
      depth: sect?.depth ?? (mType === 'column' ? 0.6 : 0.65),
      length: Number(length.toFixed(3)),
      betaAngleDeg,
    };
    frames.push(frame);

    // Separate DesignDB rebar into Midas Gen's two native modes:
    // 1) Sorted by Property: RcDesignBeamSectTable / RcDesignColumnSectTable (unified per Section ID)
    // 2) Sorted by Member:   RcDesignBeamTable / RcDesignColumnTable (individual per BeamMember/ColumnMember)
    const propMatch =
      mType === 'column'
        ? colRebarBySection.get(sectId)
        : mType === 'beam'
          ? beamRebarBySection.get(sectId)
          : undefined;
    const memMatch =
      mType === 'column'
        ? colRebarByMember.get(memberIdNum) || colRebarByMember.get(elemId)
        : mType === 'beam'
          ? beamRebarByMember.get(memberIdNum) || beamRebarByMember.get(elemId)
          : undefined;

    // Preserve actual BeamMember/ColumnMember ID so sub-elements of the same member
    // stay grouped cleanly during column-to-column bay merging (no midspan pollution).
    if (propMatch) {
      midasRebarByProperty[frameId] = { ...propMatch, memberId: memberIdNum };
      propertyRebarMatchedFrames++;
    }
    if (memMatch) {
      midasRebarByMember[frameId] = { ...memMatch, memberId: memberIdNum };
      memberRebarMatchedFrames++;
    }
    const defaultMatch = propMatch || memMatch;
    if (defaultMatch) {
      midasRebarByFrame[frameId] = { ...defaultMatch, memberId: memberIdNum };
      rebarMatchedFrames++;
    }
  }

  if (frames.length === 0 && walls.length === 0) {
    throw new Error('未能從 .mgn 檔案的 ElementTable 建立任何有效的梁柱或剪力牆構件。');
  }

  // 9. Build Initial DesignDB Case Results (Rebar-driven preview until Beam Force CSV is overlaid)
  const defaultCaseId = 'MIDAS_DESIGN_DB';
  const loadCases: LoadCaseDef[] = [
    {
      id: defaultCaseId,
      name: rebarMatchedFrames > 0 ? 'Midas 配筋設計 (DesignDB)' : 'Midas 模型幾何 (未附內力表)',
      category: 'combo',
      description:
        rebarMatchedFrames > 0
          ? `由 Midas Gen .mgn DesignDB 匯入 ${rebarMatchedFrames} 筆梁柱配筋（可再附加 Beam Force CSV 疊加桿件內力）`
          : '由 Midas Gen .mgn 匯入之幾何模型（請附加 Beam Force CSV 以載入桿件內力）',
    },
  ];

  const nodeDisplacements: Record<string, NodeDisplacement> = {};
  for (const nd of nodes) {
    nodeDisplacements[nd.id] = { ux: 0, uy: 0, uz: 0 };
  }

  const frameForces: Record<string, FrameForceResult> = {};
  for (const fr of frames) {
    const rebar = midasRebarByFrame[fr.id];
    const preview = estimateMidasRebarIntensity(fr, rebar);
    frameForces[fr.id] = {
      frameId: fr.id,
      maxP: 0,
      maxV2: 0,
      maxM3: 0,
      dcRatio: preview.dcPreview,
      pmmRatio: preview.dcPreview,
      shearRatio: 0,
      governingNote: preview.note,
      stations: [
        { ratio: 0, dist: 0, p: 0, v2: 0, m3: 0 },
        { ratio: 0.5, dist: Number((fr.length / 2).toFixed(2)), p: 0, v2: 0, m3: 0 },
        { ratio: 1, dist: fr.length, p: 0, v2: 0, m3: 0 },
      ],
    };
  }

  const storyResponses: StoryResponse[] = stories.map((st) => ({
    story: st.name,
    elevation: st.elevation,
    driftX: 0,
    driftY: 0,
    shearX: 0,
    shearY: 0,
    overturningX: 0,
    overturningY: 0,
    maxDispX: 0,
    maxDispY: 0,
  }));

  const resultsByCase: Record<string, CaseResults> = {
    [defaultCaseId]: {
      caseId: defaultCaseId,
      baseShearX: 0,
      baseShearY: 0,
      maxRoofDispX: 0,
      maxRoofDispY: 0,
      maxDriftX: 0,
      maxDriftY: 0,
      nodeDisplacements,
      storyResponses,
      frameForces,
    },
  };

  const beamCount = frames.filter((f) => f.type === 'beam').length;
  const columnCount = frames.filter((f) => f.type === 'column').length;
  const braceCount = frames.filter((f) => f.type === 'brace').length;

  // Pick the most frequently assigned concrete material as primaryMaterial (fallback to first concrete material)
  let primaryMaterial: MidasMaterialSummary | undefined = concreteMaterials[0] ?? materialMap.values().next().value;
  let bestMatCount = -1;
  for (const cm of concreteMaterials) {
    const cnt = cm.id !== undefined ? (matUsageCount.get(cm.id) || 0) : 0;
    if (cnt > bestMatCount) {
      bestMatCount = cnt;
      primaryMaterial = cm;
    }
  }

  let model: StructuralModel = {
    metadata: {
      id: `midas-mgn-${Date.now()}`,
      name: projectTitle,
      description: `由 Midas Gen .mgn 匯入（${stories.length} 層 · ${beamCount} 梁 · ${columnCount} 柱${
        walls.length > 0 ? ` · ${walls.length} 牆` : ''
      } · ${rebarMatchedFrames} 筆配筋設計）`,
      units: {
        force: 'kN',
        length: 'm',
        moment: 'kN·m',
        displacement: 'mm',
      },
      designCode: `${designCode} (${rebarCode})`,
      source: 'midas',
      timestamp: new Date().toLocaleString('zh-TW'),
      etabsVersion: `Midas Gen (.mgn ${designCode})`,
    },
    stories,
    nodes,
    frames,
    walls: walls.length > 0 ? walls : undefined,
    loadCases,
    resultsByCase,
    modalData: [],
    midasRebarByFrame: rebarMatchedFrames > 0 ? midasRebarByFrame : undefined,
    midasRebarByProperty: propertyRebarMatchedFrames > 0 ? midasRebarByProperty : undefined,
    midasRebarByMember: memberRebarMatchedFrames > 0 ? midasRebarByMember : undefined,
    midasMaterial: primaryMaterial,
    midasMaterials: concreteMaterials.length > 0 ? concreteMaterials : undefined,
  };

  let appliedForceRows = 0;
  let matchedForceFrames = 0;

  if (resultOverlay) {
    const overlayRes = applyMidasResultCsvToModel(
      resultOverlay.text,
      model,
      resultOverlay.fileName,
      resultOverlay.unitSystem || unitSystem
    );
    model = overlayRes.model;
    appliedForceRows = overlayRes.rowsProcessed;
    matchedForceFrames = overlayRes.matchedFrames;
  }

  return {
    model,
    diagnostics: {
      nodeCount: nodes.length,
      beamCount,
      columnCount,
      braceCount,
      wallCount: walls.length,
      storyCount: stories.length,
      rebarMatchedFrames,
      propertyRebarMatchedFrames,
      memberRebarMatchedFrames,
      appliedForceRows,
      matchedForceFrames,
      warnings,
    },
  };
}

// ---------------------------------------------------------------------------
// Secondary Support: Classic Midas Gen `.mgt` / `.mct` Text Command Parser
// ---------------------------------------------------------------------------

function splitCsvRow(line: string, delimiter: ',' | '\t' = ','): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseMgtBlocks(text: string): Map<string, string[]> {
  const blocks = new Map<string, string[]>();
  let currentKey: string | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('*')) {
      const key = line
        .slice(1)
        .split(/[,\s;]/)[0]
        .toUpperCase()
        .replace(/-/g, '_');
      currentKey = key;
      if (!blocks.has(key)) blocks.set(key, []);
      continue;
    }
    if (currentKey) {
      blocks.get(currentKey)!.push(line);
    }
  }
  return blocks;
}

function detectMgtUnits(unitLines: string[]): { unitSystem: EtabsUnitSystem; note: string } {
  const raw = (unitLines[0] || '').toUpperCase();
  const cols = splitCsvRow(raw);
  const f = (cols[0] || '').trim();
  const l = (cols[1] || '').trim();
  if (f.includes('TON') && l === 'CM') return { unitSystem: 'tf_cm', note: `由 *UNIT 自動偵測：${f}, ${l}` };
  if (f.includes('TON')) return { unitSystem: 'tf_m', note: `由 *UNIT 自動偵測：${f || 'TONF'}, ${l || 'M'}` };
  if (f.includes('KGF') && l === 'CM') return { unitSystem: 'kgf_cm', note: `由 *UNIT 自動偵測：${f}, ${l}` };
  if (f.includes('KGF')) return { unitSystem: 'kgf_m', note: `由 *UNIT 自動偵測：${f}, ${l}` };
  if (f.includes('KN') && l === 'MM') return { unitSystem: 'kN_mm', note: `由 *UNIT 自動偵測：${f}, ${l}` };
  if (f.includes('KN')) return { unitSystem: 'kN_m', note: `由 *UNIT 自動偵測：${f}, ${l}` };
  if (f.includes('KIP')) return { unitSystem: 'kip_ft', note: `由 *UNIT 自動偵測：${f}, ${l}` };
  return { unitSystem: 'tf_m', note: '未偵測到 *UNIT，預設使用台灣慣用 tonf, m' };
}

function parseMgtTextToModel(
  bytes: ArrayBuffer,
  fileName: string,
  unitSystem: EtabsUnitSystem,
  resultOverlay?: { text: string; fileName: string; unitSystem?: EtabsUnitSystem }
): { model: StructuralModel; diagnostics: MidasParseDiagnostics } {
  const { text } = decodeMidasText(bytes);
  const blocks = parseMgtBlocks(text);
  const uf = ETABS_UNIT_SYSTEMS[unitSystem];
  const warnings: string[] = [];

  // Stories
  const rawStories: Array<{ name: string; elevation: number }> = [];
  for (const line of blocks.get('STORY') || []) {
    const cols = splitCsvRow(line);
    if (cols.length < 2) continue;
    const elev = parseFloat(cols[1]);
    if (!Number.isNaN(elev)) rawStories.push({ name: cols[0], elevation: elev * uf.lengthToM });
  }
  rawStories.sort((a, b) => a.elevation - b.elevation);

  // Nodes
  const rawNodes: Array<{ id: string; x: number; y: number; z: number }> = [];
  let minZ = Infinity;
  for (const line of blocks.get('NODE') || []) {
    const cols = splitCsvRow(line);
    if (cols.length < 4) continue;
    const x = parseFloat(cols[1]) * uf.lengthToM;
    const y = parseFloat(cols[2]) * uf.lengthToM;
    const z = parseFloat(cols[3]) * uf.lengthToM;
    if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) continue;
    if (z < minZ) minZ = z;
    rawNodes.push({ id: cols[0], x, y, z });
  }

  if (rawNodes.length === 0) {
    throw new Error('未在 .mgt 檔案中解析到任何 *NODE 節點資料。');
  }

  const stories: StoryDef[] =
    rawStories.length > 0
      ? rawStories.map((st, idx) => ({
          name: st.name,
          elevation: Number(st.elevation.toFixed(3)),
          height:
            idx > 0
              ? Math.max(0.5, Number((st.elevation - rawStories[idx - 1].elevation).toFixed(3)))
              : 3.6,
        }))
      : Array.from(new Set(rawNodes.map((n) => Number(n.z.toFixed(2)))))
          .sort((a, b) => a - b)
          .map((z, idx, arr) => ({
            name: idx === 0 ? 'BASE' : `${idx}F`,
            elevation: z,
            height: idx > 0 ? Math.max(0.5, Number((z - arr[idx - 1]).toFixed(2))) : 3.6,
          }));

  const nodeMap = new Map<string, NodeDef>();
  const nodes: NodeDef[] = rawNodes.map((rn) => {
    const nd: NodeDef = {
      id: rn.id,
      x: Number(rn.x.toFixed(4)),
      y: Number(rn.y.toFixed(4)),
      z: Number(rn.z.toFixed(4)),
      story: inferStoryNameForZ(rn.z, stories),
      isSupport: Math.abs(rn.z - minZ) < 0.05,
    };
    nodeMap.set(nd.id, nd);
    return nd;
  });

  // Sections
  const sectMap = new Map<string, { name: string; width: number; depth: number }>();
  for (const line of blocks.get('SECTION') || []) {
    const cols = splitCsvRow(line);
    if (cols.length < 3) continue;
    const id = cols[0];
    const name = cols[2] || `SEC_${id}`;
    const sbIdx = cols.findIndex((c) => ['SB', 'SR', 'H', 'BOX'].includes(c.toUpperCase()));
    let width = 0.4;
    let depth = 0.65;
    if (sbIdx >= 0 && cols.length >= sbIdx + 4) {
      const hVal = parseFloat(cols[sbIdx + 2]);
      const bVal = parseFloat(cols[sbIdx + 3]);
      if (Number.isFinite(hVal) && hVal > 0) depth = hVal * uf.lengthToM;
      if (Number.isFinite(bVal) && bVal > 0) width = bVal * uf.lengthToM;
    }
    sectMap.set(id, { name, width, depth });
  }

  // Elements
  const frames: FrameDef[] = [];
  const walls: WallDef[] = [];
  for (const line of blocks.get('ELEMENT') || []) {
    const cols = splitCsvRow(line);
    if (cols.length < 6) continue;
    const eid = cols[0];
    const kind = cols[1].toUpperCase();
    const sectId = cols[3];
    if (kind === 'WALL' || kind === 'PLATE') {
      const cids = cols.slice(4, 8).filter((nid) => nodeMap.has(nid));
      if (cids.length >= 3) {
        const avgZ = cids.reduce((s, nid) => s + (nodeMap.get(nid)?.z ?? 0), 0) / cids.length;
        walls.push({
          id: `W${eid}`,
          label: `W${eid}`,
          story: inferStoryNameForZ(avgZ, stories),
          nodeIds: cids,
          thickness: 0.25,
        });
      }
      continue;
    }

    const nI = nodeMap.get(cols[4]);
    const nJ = nodeMap.get(cols[5]);
    if (!nI || !nJ) continue;
    const dx = nJ.x - nI.x;
    const dy = nJ.y - nI.y;
    const dz = nJ.z - nI.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-4) continue;
    const dxy = Math.hypot(dx, dy);
    const sect = sectMap.get(sectId);
    const mType: MemberType =
      Math.abs(dz) > 0.1 && dxy < 0.05
        ? 'column'
        : Math.abs(dz) / length > 0.25 && dxy > 0.1
          ? 'brace'
          : 'beam';
    const botZ = Math.min(nI.z, nJ.z);
    const topZ = Math.max(nI.z, nJ.z);
    const rawBetaMgt = parseFloat(cols[6] || '0');
    const betaAngleDeg = Number.isFinite(rawBetaMgt) ? Number(rawBetaMgt.toFixed(3)) : 0;
    frames.push({
      id: eid,
      label: sect?.name ? `${sect.name}-${eid}` : `${mType === 'column' ? 'C' : 'B'}${eid}`,
      type: mType,
      story:
        mType === 'column' || mType === 'brace'
          ? inferColumnStoryName(botZ, topZ, stories)
          : inferStoryNameForZ(topZ, stories),
      nodeI: nI.id,
      nodeJ: nJ.id,
      section: sect?.name || 'RC',
      material: 'RC',
      width: sect?.width ?? 0.45,
      depth: sect?.depth ?? 0.65,
      length: Number(length.toFixed(3)),
      betaAngleDeg,
    });
  }

  const defaultCaseId = 'MGT_GEOMETRY';
  const frameForces: Record<string, FrameForceResult> = {};
  for (const fr of frames) {
    frameForces[fr.id] = {
      frameId: fr.id,
      maxP: 0,
      maxV2: 0,
      maxM3: 0,
      dcRatio: 0,
      pmmRatio: 0,
      shearRatio: 0,
      governingNote: '已匯入 Midas .mgt 幾何（請附加 Beam Force CSV 疊加內力）',
      stations: [
        { ratio: 0, dist: 0, p: 0, v2: 0, m3: 0 },
        { ratio: 0.5, dist: Number((fr.length / 2).toFixed(2)), p: 0, v2: 0, m3: 0 },
        { ratio: 1, dist: fr.length, p: 0, v2: 0, m3: 0 },
      ],
    };
  }

  let model: StructuralModel = {
    metadata: {
      id: `midas-mgt-${Date.now()}`,
      name: fileName.replace(/\.(mgt|mct)$/i, ''),
      description: `由 Midas Gen (.mgt) 匯入（${stories.length} 層 · ${frames.length} 桿件）`,
      units: { force: 'kN', length: 'm', moment: 'kN·m', displacement: 'mm' },
      designCode: '台灣建築物混凝土結構設計規範 (112年)',
      source: 'midas',
      timestamp: new Date().toLocaleString('zh-TW'),
      etabsVersion: 'Midas Gen (.mgt)',
    },
    stories,
    nodes,
    frames,
    walls: walls.length > 0 ? walls : undefined,
    loadCases: [
      {
        id: defaultCaseId,
        name: 'MGT 幾何模型',
        category: 'gravity',
        description: '由 Midas Gen .mgt 匯入之 3D 幾何模型',
      },
    ],
    resultsByCase: {
      [defaultCaseId]: {
        caseId: defaultCaseId,
        baseShearX: 0,
        baseShearY: 0,
        maxRoofDispX: 0,
        maxRoofDispY: 0,
        maxDriftX: 0,
        maxDriftY: 0,
        nodeDisplacements: Object.fromEntries(nodes.map((n) => [n.id, { ux: 0, uy: 0, uz: 0 }])),
        storyResponses: stories.map((st) => ({
          story: st.name,
          elevation: st.elevation,
          driftX: 0,
          driftY: 0,
          shearX: 0,
          shearY: 0,
          overturningX: 0,
          overturningY: 0,
          maxDispX: 0,
          maxDispY: 0,
        })),
        frameForces,
      },
    },
    modalData: [],
  };

  let appliedForceRows = 0;
  let matchedForceFrames = 0;
  if (resultOverlay) {
    const res = applyMidasResultCsvToModel(
      resultOverlay.text,
      model,
      resultOverlay.fileName,
      resultOverlay.unitSystem || unitSystem
    );
    model = res.model;
    appliedForceRows = res.rowsProcessed;
    matchedForceFrames = res.matchedFrames;
  }

  return {
    model,
    diagnostics: {
      nodeCount: nodes.length,
      beamCount: frames.filter((f) => f.type === 'beam').length,
      columnCount: frames.filter((f) => f.type === 'column').length,
      braceCount: frames.filter((f) => f.type === 'brace').length,
      wallCount: walls.length,
      storyCount: stories.length,
      rebarMatchedFrames: 0,
      appliedForceRows,
      matchedForceFrames,
      warnings,
    },
  };
}

// ---------------------------------------------------------------------------
// Midas Gen Result Tables Overlay (Beam/Column Force, Story Drift, Story Shear)
// Supports: .xlsx / .xls (Export to Excel), .csv / .txt, Ctrl+V clipboard TSV,
// English + Traditional/Simplified Chinese headers, and Midas Open API JSON.
// ---------------------------------------------------------------------------

export interface MidasForceApplyResult {
  model: StructuralModel;
  kind: MidasCsvKind;
  rowsProcessed: number;
  matchedFrames: number;
  matchedBeams: number;
  matchedColumns: number;
  loadCaseCount: number;
  detectedUnit: EtabsUnitSystem;
}

function inferLoadCaseCategory(name: string): LoadCaseCategory {
  const u = name.toUpperCase();
  if (u.includes('COMB') || u.includes('+') || u.includes('LCB') || u.includes('ENV') || u.includes('組合') || u.includes('组合')) {
    return 'combo';
  }
  if (u.includes('EQ') || u.includes('SEIS') || u.includes('EX') || u.includes('EY') || u.includes('RS') || u.includes('地震')) {
    return 'seismic';
  }
  if ((u.includes('W') && (u.includes('WIND') || u.includes('WX') || u.includes('WY'))) || u.includes('風')) {
    return 'wind';
  }
  if (u.includes('MODE') || u.includes('模態')) return 'modal';
  return 'gravity';
}

function isBeamElemHeader(h: string): boolean {
  const clean = h.replace(/\s+/g, '');
  return (
    clean === 'elem' ||
    clean.startsWith('elem') ||
    clean.includes('element') ||
    clean === 'member' ||
    clean.includes('元素') ||
    clean.includes('單元') ||
    clean.includes('单元') ||
    clean.includes('桿件') ||
    clean.includes('杆件')
  );
}

function isBeamForceValueHeader(h: string): boolean {
  const clean = h.replace(/\s+/g, '');
  return (
    clean.includes('axial') ||
    clean.includes('moment-y') ||
    clean.includes('moment_y') ||
    clean.includes('shear-z') ||
    clean.includes('shear_z') ||
    clean.includes('moment-z') ||
    clean.includes('shear-y') ||
    clean.includes('軸力') ||
    clean.includes('轴力') ||
    clean.includes('彎矩') ||
    clean.includes('弯矩') ||
    clean.includes('剪力') ||
    clean === 'my' ||
    clean === 'mz' ||
    clean === 'fz' ||
    clean === 'fy' ||
    clean === 'fx'
  );
}

function isStoryHeader(h: string): boolean {
  const clean = h.replace(/\s+/g, '');
  return clean === 'story' || clean.includes('story') || clean.includes('樓層') || clean.includes('楼层');
}

export function detectMidasResultCsvKind(text: string): MidasCsvKind {
  const headerBlob = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 20)
    .join(' ')
    .toLowerCase();

  if (
    (headerBlob.includes('elem') ||
      headerBlob.includes('element') ||
      headerBlob.includes('元素') ||
      headerBlob.includes('單元') ||
      headerBlob.includes('单元') ||
      headerBlob.includes('桿件') ||
      headerBlob.includes('杆件')) &&
    (headerBlob.includes('axial') ||
      headerBlob.includes('moment') ||
      headerBlob.includes('shear') ||
      headerBlob.includes('軸力') ||
      headerBlob.includes('轴力') ||
      headerBlob.includes('彎矩') ||
      headerBlob.includes('弯矩') ||
      headerBlob.includes('剪力'))
  ) {
    return 'beamForce';
  }
  if (
    (headerBlob.includes('story') || headerBlob.includes('樓層') || headerBlob.includes('楼层')) &&
    (headerBlob.includes('drift') || headerBlob.includes('層間位移') || headerBlob.includes('层间位移'))
  ) {
    return 'storyDrift';
  }
  if (
    (headerBlob.includes('story') || headerBlob.includes('樓層') || headerBlob.includes('楼层')) &&
    (headerBlob.includes('shear') ||
      headerBlob.includes('層剪力') ||
      headerBlob.includes('层剪力') ||
      (headerBlob.includes('fx') && headerBlob.includes('fy')))
  ) {
    return 'storyShear';
  }
  return 'unknown';
}

export function extractTextFromMidasExcel(bytes: ArrayBuffer): {
  text: string;
  sheetName: string;
  kind: MidasCsvKind;
} {
  const wb = XLSX.read(bytes, { type: 'array' });
  if (!wb.SheetNames.length) {
    throw new Error('Excel 檔案中沒有任何工作表。');
  }

  let fallbackText = '';
  let fallbackSheet = wb.SheetNames[0];

  // Prioritize Beam Force sheet if workbook has multiple sheets
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const tsv = XLSX.utils.sheet_to_csv(sheet, { FS: '\t', RS: '\n', blankrows: false });
    if (!fallbackText) {
      fallbackText = tsv;
      fallbackSheet = name;
    }
    const kind = detectMidasResultCsvKind(tsv);
    if (kind === 'beamForce') {
      return { text: tsv, sheetName: name, kind };
    }
  }

  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const tsv = XLSX.utils.sheet_to_csv(sheet, { FS: '\t', RS: '\n', blankrows: false });
    const kind = detectMidasResultCsvKind(tsv);
    if (kind !== 'unknown') {
      return { text: tsv, sheetName: name, kind };
    }
  }

  return { text: fallbackText, sheetName: fallbackSheet, kind: detectMidasResultCsvKind(fallbackText) };
}

function parsePartToRatio(partRaw: string): number {
  const s = partRaw.trim().toUpperCase();
  if (!s) return 0.5;
  if (s.startsWith('I') || s === 'START' || s.includes('始端')) return 0;
  if (s.startsWith('J') || s === 'END' || s.includes('終端') || s.includes('终端')) return 1;
  if (s.includes('1/4') || s === '0.25') return 0.25;
  if (s.includes('1/2') || s === '0.5' || s.includes('MID') || s.includes('中')) return 0.5;
  if (s.includes('3/4') || s === '0.75') return 0.75;
  const frac = s.match(/(\d+)\s*\/\s*(\d+)/);
  if (frac) {
    const den = Number(frac[2]);
    if (den > 0) return Math.min(1, Math.max(0, Number(frac[1]) / den));
  }
  const num = parseFloat(s);
  return !Number.isNaN(num) && num <= 1 ? Math.max(0, num) : 0.5;
}

function detectUnitFromHeaderContext(contextLower: string, fallback: EtabsUnitSystem): EtabsUnitSystem {
  if (contextLower.includes('tonf') && contextLower.includes('cm')) return 'tf_cm';
  if (contextLower.includes('tonf') || contextLower.includes('(tf') || contextLower.includes('tf·m') || contextLower.includes('tf*m')) {
    return contextLower.includes('cm') ? 'tf_cm' : 'tf_m';
  }
  if (contextLower.includes('kgf') && contextLower.includes('cm')) return 'kgf_cm';
  if (contextLower.includes('kn') && contextLower.includes('mm')) return 'kN_mm';
  if (contextLower.includes('kn') && contextLower.includes('m')) return 'kN_m';
  if (contextLower.includes('kip')) return 'kip_ft';
  return fallback;
}

function parseNumCell(raw: string | undefined): number {
  if (!raw) return NaN;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '--') return NaN;
  return parseFloat(cleaned);
}

export function applyMidasResultCsvToModel(
  text: string,
  baseModel: StructuralModel,
  fileName: string,
  unitSystem: EtabsUnitSystem = 'tf_m'
): MidasForceApplyResult {
  const kind = detectMidasResultCsvKind(text);
  if (kind === 'unknown') {
    throw new Error(
      '無法辨識此 Midas 結果報表，請確認為 Result Tables → Beam → Force（含 Elem/元素、Load/載重、Axial/軸力、Moment-y/彎矩）或 Story Drift / Shear 報表。'
    );
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  // Detect delimiter from the most column-rich line within first 25 lines
  let bestTab = 0;
  let bestComma = 0;
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    bestTab = Math.max(bestTab, lines[i].split('\t').length);
    bestComma = Math.max(bestComma, lines[i].split(',').length);
  }
  const delimiter: ',' | '\t' = bestTab >= bestComma && bestTab >= 3 ? '\t' : ',';

  let headerIdx = -1;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const cols = splitCsvRow(lines[i], delimiter).map((c) => c.trim().toLowerCase());
    if (
      (kind === 'beamForce' &&
        cols.some((c) => isBeamElemHeader(c)) &&
        cols.some((c) => isBeamForceValueHeader(c))) ||
      (kind !== 'beamForce' && cols.some((c) => isStoryHeader(c)))
    ) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }
  if (headerIdx === -1) throw new Error('找不到 Midas 報表欄位標題列。');

  // Inspect title rows above header AND optional unit sub-row immediately after header
  const unitProbeLines = [
    ...lines.slice(0, headerIdx + 1),
    ...(headerIdx + 1 < lines.length ? [lines[headerIdx + 1]] : []),
  ]
    .join(' ')
    .toLowerCase();
  const effectiveUnit = detectUnitFromHeaderContext(unitProbeLines, unitSystem);
  const uf = ETABS_UNIT_SYSTEMS[effectiveUnit];

  const colIndex = (preds: Array<(h: string) => boolean>) => {
    for (const pred of preds) {
      const idx = headers.findIndex(pred);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  if (kind === 'beamForce') {
    const iElem = colIndex([
      (h) => h === 'elem' || h === 'element' || h === '元素' || h === '單元' || h === '单元',
      (h) => isBeamElemHeader(h),
    ]);
    const iLoad = colIndex([
      (h) => h === 'load' || h === '荷載' || h === '載重' || h === '载重' || h === '工況' || h === '工况',
      (h) =>
        h.includes('load') ||
        h.includes('case') ||
        h.includes('comb') ||
        h.includes('荷載') ||
        h.includes('載重') ||
        h.includes('工況') ||
        h.includes('組合'),
    ]);
    const iPart = colIndex([
      (h) => h === 'part' || h === '位置' || h === '截面' || h === '斷面',
      (h) => h.includes('part') || h.includes('station') || h.includes('位置') || h.includes('截面'),
    ]);
    const iAxial = colIndex([
      (h) => h.includes('axial') || h.includes('軸力') || h.includes('轴力') || h === 'p' || h === 'fx',
    ]);
    const iShearZ = colIndex([
      (h) =>
        h.includes('shear-z') ||
        h.includes('shear - z') ||
        h.includes('shear_z') ||
        h.includes('剪力-z') ||
        h.includes('剪力z') ||
        h === 'fz' ||
        h === 'v2' ||
        h === 'vz',
    ]);
    const iShearY = colIndex([
      (h) =>
        h.includes('shear-y') ||
        h.includes('shear - y') ||
        h.includes('shear_y') ||
        h.includes('剪力-y') ||
        h.includes('剪力y') ||
        h === 'fy' ||
        h === 'v3' ||
        h === 'vy',
    ]);
    const iMomY = colIndex([
      (h) =>
        h.includes('moment-y') ||
        h.includes('moment - y') ||
        h.includes('moment_y') ||
        h.includes('彎矩-y') ||
        h.includes('弯矩-y') ||
        h.includes('彎矩y') ||
        h.includes('弯矩y') ||
        h === 'my' ||
        h === 'm3',
    ]);
    const iMomZ = colIndex([
      (h) =>
        h.includes('moment-z') ||
        h.includes('moment - z') ||
        h.includes('moment_z') ||
        h.includes('彎矩-z') ||
        h.includes('弯矩-z') ||
        h.includes('彎矩z') ||
        h.includes('弯矩z') ||
        h === 'mz' ||
        h === 'm2',
    ]);

    const frameById = new Map<string, FrameDef>();
    const framesByMemberId = new Map<string, FrameDef[]>();
    for (const fr of baseModel.frames) {
      frameById.set(fr.id, fr);
      frameById.set(fr.label, fr);
      // Also allow numeric suffix match if user pasted pure element number (e.g. "36" matching "G5-36" -> fr.id is already "36")
      if (fr.memberId) {
        const list = framesByMemberId.get(fr.memberId) || [];
        list.push(fr);
        framesByMemberId.set(fr.memberId, list);
      }
    }

    const forcesByCase = new Map<string, Map<string, ForceStation[]>>();
    let rowsProcessed = 0;
    let lastElemKey = '';
    let lastLoadName = 'MIDAS_FORCE';
    const unmatchedSet = new Set<string>();

    for (let i = headerIdx + 1; i < lines.length; i++) {
      const cols = splitCsvRow(lines[i], delimiter);
      if (cols.length < 3) continue;

      const rawElem = (iElem >= 0 ? cols[iElem] : '')?.trim() || '';
      const rawLoad = (iLoad >= 0 ? cols[iLoad] : '')?.trim() || '';
      const pVal = iAxial >= 0 ? parseNumCell(cols[iAxial]) : NaN;
      const vzVal = iShearZ >= 0 ? parseNumCell(cols[iShearZ]) : NaN;
      const vyVal = iShearY >= 0 ? parseNumCell(cols[iShearY]) : NaN;
      const myVal = iMomY >= 0 ? parseNumCell(cols[iMomY]) : NaN;
      const mzVal = iMomZ >= 0 ? parseNumCell(cols[iMomZ]) : NaN;

      // Skip unit sub-header rows (e.g. "(tonf)", "(tonf·m)") or total/summary rows with no numeric force
      if (
        Number.isNaN(pVal) &&
        Number.isNaN(myVal) &&
        Number.isNaN(mzVal) &&
        Number.isNaN(vzVal) &&
        Number.isNaN(vyVal)
      ) {
        continue;
      }

      const elemKey = rawElem || lastElemKey;
      if (!elemKey) continue;
      lastElemKey = elemKey;

      const loadName = rawLoad || lastLoadName;
      lastLoadName = loadName;

      const matchedList = frameById.has(elemKey)
        ? [frameById.get(elemKey)!]
        : framesByMemberId.get(elemKey) || [];
      if (matchedList.length === 0) {
        if (unmatchedSet.size < 8) unmatchedSet.add(elemKey);
        continue;
      }

      const ratio = iPart >= 0 ? parsePartToRatio(cols[iPart] || '') : 0.5;
      const pKn = (Number.isNaN(pVal) ? 0 : pVal) * uf.forceToKn;

      // In Midas Gen local axes:
      // - For beams: strong-axis bending is Moment-y (My), vertical shear is Shear-z (Fz).
      // - For columns: biaxial bending uses max(|My|, |Mz|) and shear uses max(|Fz|, |Fy|).
      const safeVz = Number.isNaN(vzVal) ? 0 : vzVal;
      const safeVy = Number.isNaN(vyVal) ? 0 : vyVal;
      const safeMy = Number.isNaN(myVal) ? 0 : myVal;
      const safeMz = Number.isNaN(mzVal) ? 0 : mzVal;

      let cm = forcesByCase.get(loadName);
      if (!cm) {
        cm = new Map();
        forcesByCase.set(loadName, cm);
      }

      for (const fr of matchedList) {
        // Beams primarily bend about local y (Moment-y) with Shear-z; fall back to Mz/Vy if My/Vz is zero
        const useStrongAxis =
          fr.type === 'beam'
            ? Math.abs(safeMy) > 0 || Math.abs(safeMz) === 0
            : Math.abs(safeMy) >= Math.abs(safeMz);
        const mPrimary = useStrongAxis ? safeMy : safeMz;
        const vPrimary =
          fr.type === 'beam'
            ? Math.abs(safeVz) > 0 || Math.abs(safeVy) === 0
              ? safeVz
              : safeVy
            : Math.abs(safeVz) >= Math.abs(safeVy)
              ? safeVz
              : safeVy;

        const v2Kn = vPrimary * uf.forceToKn;
        const m3Knm = mPrimary * uf.momentToKnm;

        let list = cm.get(fr.id);
        if (!list) {
          list = [];
          cm.set(fr.id, list);
        }
        list.push({
          ratio: Number(ratio.toFixed(3)),
          dist: Number((ratio * fr.length).toFixed(2)),
          p: Number(pKn.toFixed(1)),
          v2: Number(v2Kn.toFixed(1)),
          m3: Number(m3Knm.toFixed(1)),
        });
      }
      rowsProcessed++;
    }

    if (rowsProcessed === 0) {
      const sampleHint =
        unmatchedSet.size > 0
          ? `（報表中出現的元素編號如：${Array.from(unmatchedSet).slice(0, 5).join(', ')}）`
          : '';
      throw new Error(
        `Midas Beam Force 報表中沒有與目前模型相符的元素編號 (Elem)${sampleHint}。請先匯入同一個 Midas Gen 模型的 .mgn / .mgt 幾何檔，再匯入該模型的 Beam Force 報表。`
      );
    }

    const nextLoadCases = baseModel.loadCases.filter(
      (c) => c.id !== 'MGT_GEOMETRY' && c.id !== 'MIDAS_DESIGN_DB'
    );
    const nextResults: Record<string, CaseResults> = { ...baseModel.resultsByCase };
    delete nextResults['MGT_GEOMETRY'];
    delete nextResults['MIDAS_DESIGN_DB'];

    const matchedFrameIds = new Set<string>();
    const matchedBeamIds = new Set<string>();
    const matchedColumnIds = new Set<string>();

    for (const [cname, frameMap] of forcesByCase.entries()) {
      if (!nextLoadCases.some((c) => c.id === cname)) {
        nextLoadCases.unshift({
          id: cname,
          name: cname,
          category: inferLoadCaseCategory(cname),
          description: `由 Midas Gen 梁柱內力表 (${fileName}) 匯入`,
        });
      }

      const tpl = nextResults[cname] || Object.values(baseModel.resultsByCase)[0];
      const nextFrameForces: Record<string, FrameForceResult> = { ...(tpl?.frameForces || {}) };

      for (const [fid, rawStations] of frameMap.entries()) {
        matchedFrameIds.add(fid);
        const fr = frameById.get(fid)!;
        if (fr.type === 'beam') matchedBeamIds.add(fid);
        else if (fr.type === 'column') matchedColumnIds.add(fid);

        const staMap = new Map<number, ForceStation>();
        for (const st of rawStations) {
          const k = Math.round(st.ratio * 20) / 20;
          const prev = staMap.get(k);
          if (!prev || Math.abs(st.m3) + Math.abs(st.v2) * 0.5 > Math.abs(prev.m3) + Math.abs(prev.v2) * 0.5) {
            staMap.set(k, st);
          }
        }
        const stations = Array.from(staMap.values()).sort((a, b) => a.ratio - b.ratio);
        let maxP = 0,
          maxV2 = 0,
          maxM3 = 0;
        for (const st of stations) {
          if (Math.abs(st.p) > Math.abs(maxP)) maxP = st.p;
          if (Math.abs(st.v2) > Math.abs(maxV2)) maxV2 = st.v2;
          if (Math.abs(st.m3) > Math.abs(maxM3)) maxM3 = st.m3;
        }
        const bCm = Math.max(fr.width * 100, 30);
        const hCm = Math.max(fr.depth * 100, 45);
        const fcFactor = (baseModel.midasMaterial?.fcKgfCm2 || 280) / 280;
        const pmmRatio = Number(
          Math.min(
            1.8,
            Math.abs(maxP) / (bCm * hCm * 1.45 * fcFactor) +
              Math.abs(maxM3) / (bCm * hCm * hCm * 0.0042 * fcFactor)
          ).toFixed(3)
        );
        const shearRatio = Number(
          Math.min(1.8, Math.abs(maxV2) / (bCm * hCm * 0.22 * Math.sqrt(fcFactor))).toFixed(3)
        );
        const rebarHint = baseModel.midasRebarByFrame?.[fid]?.summaryText;

        nextFrameForces[fid] = {
          frameId: fid,
          maxP: Number(maxP.toFixed(1)),
          maxV2: Number(maxV2.toFixed(1)),
          maxM3: Number(maxM3.toFixed(1)),
          dcRatio: Number(Math.max(pmmRatio, shearRatio).toFixed(3)),
          pmmRatio,
          shearRatio,
          governingNote: rebarHint
            ? `Midas 內力 (${fileName}) · ${rebarHint}`
            : `由 Midas Gen 梁柱內力表 (${fileName}) 匯入`,
          stations:
            stations.length >= 2
              ? stations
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
                ],
        };
      }

      nextResults[cname] = {
        ...(tpl || {
          caseId: cname,
          baseShearX: 0,
          baseShearY: 0,
          maxRoofDispX: 0,
          maxRoofDispY: 0,
          maxDriftX: 0,
          maxDriftY: 0,
          nodeDisplacements: {},
          storyResponses: [],
        }),
        caseId: cname,
        frameForces: nextFrameForces,
      };
    }

    return {
      model: {
        ...baseModel,
        metadata: {
          ...baseModel.metadata,
          source: 'midas',
          timestamp: new Date().toLocaleString('zh-TW'),
        },
        loadCases: nextLoadCases,
        resultsByCase: nextResults,
      },
      kind,
      rowsProcessed,
      matchedFrames: matchedFrameIds.size,
      matchedBeams: matchedBeamIds.size,
      matchedColumns: matchedColumnIds.size,
      loadCaseCount: forcesByCase.size,
      detectedUnit: effectiveUnit,
    };
  }

  // Story Drift or Story Shear
  const iStory = colIndex([(h) => isStoryHeader(h)]);
  const iLoad = colIndex([
    (h) =>
      h === 'load' ||
      h.includes('load') ||
      h.includes('case') ||
      h.includes('荷載') ||
      h.includes('載重') ||
      h.includes('工況'),
  ]);
  const iDir = colIndex([(h) => h.includes('dir') || h.includes('方向')]);
  const iDrift = colIndex([(h) => h.includes('drift ratio') || h.includes('drift') || h.includes('位移角')]);
  const iVx = colIndex([(h) => h.includes('shear-x') || h.includes('shear x') || h === 'fx' || h === 'vx']);
  const iVy = colIndex([(h) => h.includes('shear-y') || h.includes('shear y') || h === 'fy' || h === 'vy']);

  const caseUpdates = new Map<string, Map<string, { dx: number; dy: number; vx: number; vy: number }>>();
  let rowsProcessed = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], delimiter);
    const story = (cols[iStory] || '').trim();
    if (!story) continue;
    const cname = (iLoad >= 0 ? cols[iLoad] : baseModel.loadCases[0]?.id || 'MIDAS_STORY').trim();
    let cm = caseUpdates.get(cname);
    if (!cm) {
      cm = new Map();
      caseUpdates.set(cname, cm);
    }
    const cur = cm.get(story) || { dx: 0, dy: 0, vx: 0, vy: 0 };
    if (iDrift >= 0) {
      const val = Math.abs(parseNumCell(cols[iDrift]));
      if (!Number.isNaN(val)) {
        const dir = (iDir >= 0 ? cols[iDir] : 'X').toUpperCase();
        if (dir.includes('Y')) cur.dy = Math.max(cur.dy, val);
        else cur.dx = Math.max(cur.dx, val);
        rowsProcessed++;
      }
    }
    if (iVx >= 0) {
      const vx = Math.abs(parseNumCell(cols[iVx])) * uf.forceToKn;
      if (!Number.isNaN(vx)) {
        cur.vx = Math.max(cur.vx, vx);
        rowsProcessed++;
      }
    }
    if (iVy >= 0) {
      const vy = Math.abs(parseNumCell(cols[iVy])) * uf.forceToKn;
      if (!Number.isNaN(vy)) {
        cur.vy = Math.max(cur.vy, vy);
        rowsProcessed++;
      }
    }
    cm.set(story, cur);
  }

  if (rowsProcessed === 0) {
    throw new Error('未在 Midas 樓層報表中解析到有效的數值列。');
  }

  const nextLoadCases = [...baseModel.loadCases];
  const nextResults: Record<string, CaseResults> = { ...baseModel.resultsByCase };

  for (const [cname, smap] of caseUpdates.entries()) {
    if (!nextLoadCases.some((c) => c.id === cname)) {
      nextLoadCases.unshift({
        id: cname,
        name: cname,
        category: inferLoadCaseCategory(cname),
        description: `由 Midas Gen 樓層報表 (${fileName}) 匯入`,
      });
    }
    const tpl = nextResults[cname] || Object.values(baseModel.resultsByCase)[0];
    let accX = 0;
    let accY = 0;
    const storyResponses: StoryResponse[] = baseModel.stories.map((st) => {
      const existing = tpl?.storyResponses.find((r) => r.story === st.name);
      const upd = smap.get(st.name);
      const dx = upd && upd.dx > 0 ? upd.dx : existing?.driftX ?? 0;
      const dy = upd && upd.dy > 0 ? upd.dy : existing?.driftY ?? 0;
      const vx = upd && upd.vx > 0 ? upd.vx : existing?.shearX ?? 0;
      const vy = upd && upd.vy > 0 ? upd.vy : existing?.shearY ?? 0;
      accX += dx * st.height * 1000;
      accY += dy * st.height * 1000;
      return {
        story: st.name,
        elevation: st.elevation,
        driftX: Number(dx.toFixed(5)),
        driftY: Number(dy.toFixed(5)),
        shearX: Number(vx.toFixed(1)),
        shearY: Number(vy.toFixed(1)),
        overturningX: Number((vx * st.elevation * 0.55).toFixed(0)),
        overturningY: Number((vy * st.elevation * 0.55).toFixed(0)),
        maxDispX: Number((existing?.maxDispX || accX).toFixed(2)),
        maxDispY: Number((existing?.maxDispY || accY).toFixed(2)),
      };
    });

    nextResults[cname] = {
      ...(tpl || {
        caseId: cname,
        baseShearX: 0,
        baseShearY: 0,
        maxRoofDispX: 0,
        maxRoofDispY: 0,
        maxDriftX: 0,
        maxDriftY: 0,
        nodeDisplacements: {},
        frameForces: {},
      }),
      caseId: cname,
      baseShearX: storyResponses[0]?.shearX ?? 0,
      baseShearY: storyResponses[0]?.shearY ?? 0,
      maxRoofDispX: storyResponses[storyResponses.length - 1]?.maxDispX ?? 0,
      maxRoofDispY: storyResponses[storyResponses.length - 1]?.maxDispY ?? 0,
      maxDriftX: Number(Math.max(...storyResponses.map((s) => s.driftX), 0).toFixed(5)),
      maxDriftY: Number(Math.max(...storyResponses.map((s) => s.driftY), 0).toFixed(5)),
      storyResponses,
    };
  }

  return {
    model: {
      ...baseModel,
      metadata: {
        ...baseModel.metadata,
        source: 'midas',
        timestamp: new Date().toLocaleString('zh-TW'),
      },
      loadCases: nextLoadCases,
      resultsByCase: nextResults,
    },
    kind,
    rowsProcessed,
    matchedFrames: 0,
    matchedBeams: 0,
    matchedColumns: 0,
    loadCaseCount: caseUpdates.size,
    detectedUnit: effectiveUnit,
  };
}

// ---------------------------------------------------------------------------
// Midas Gen Open API (REST POST /post/TABLE -> BEAMFORCE) Parser & Client
// ---------------------------------------------------------------------------

interface MidasApiTableBlock {
  FORCE?: string;
  DIST?: string;
  HEAD?: string[];
  DATA?: Array<Array<string | number>>;
}

function mapMidasApiUnit(forceRaw?: string, distRaw?: string, fallback: EtabsUnitSystem = 'tf_m'): EtabsUnitSystem {
  const f = (forceRaw || '').toUpperCase();
  const d = (distRaw || '').toUpperCase();
  if (f === 'TONF' || f === 'TF') return d === 'CM' ? 'tf_cm' : 'tf_m';
  if (f === 'KGF') return 'kgf_cm';
  if (f === 'KN') return d === 'MM' ? 'kN_mm' : 'kN_m';
  if (f === 'KIPS' || f === 'KIP') return 'kip_ft';
  return fallback;
}

export function isMidasApiTableJson(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  for (const val of Object.values(obj)) {
    if (
      val &&
      typeof val === 'object' &&
      Array.isArray((val as MidasApiTableBlock).HEAD) &&
      Array.isArray((val as MidasApiTableBlock).DATA)
    ) {
      return true;
    }
  }
  return false;
}

export function applyMidasApiTableJsonToModel(
  raw: unknown,
  baseModel: StructuralModel,
  sourceLabel = 'Midas Open API',
  fallbackUnit: EtabsUnitSystem = 'tf_m'
): MidasForceApplyResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Midas Open API 回傳內容不是有效的 JSON 物件。');
  }
  const obj = raw as Record<string, unknown>;
  let tableBlock: MidasApiTableBlock | null = null;
  for (const val of Object.values(obj)) {
    if (
      val &&
      typeof val === 'object' &&
      Array.isArray((val as MidasApiTableBlock).HEAD) &&
      Array.isArray((val as MidasApiTableBlock).DATA)
    ) {
      tableBlock = val as MidasApiTableBlock;
      break;
    }
  }
  if (!tableBlock || !tableBlock.HEAD || !tableBlock.DATA) {
    throw new Error('JSON 中找不到 Midas Open API TABLE 結構（缺少 HEAD / DATA 欄位）。');
  }

  const unitSystem = mapMidasApiUnit(tableBlock.FORCE, tableBlock.DIST, fallbackUnit);
  const tsvLines: string[] = [
    tableBlock.HEAD.map((h) => String(h ?? '')).join('\t'),
    ...tableBlock.DATA.map((row) => row.map((cell) => String(cell ?? '')).join('\t')),
  ];
  return applyMidasResultCsvToModel(tsvLines.join('\n'), baseModel, sourceLabel, unitSystem);
}

export async function fetchMidasApiBeamForces(
  baseUrl: string,
  mapiKey: string,
  loadCaseNames: string[] = []
): Promise<unknown> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanKey = mapiKey.trim();
  if (!cleanBase) throw new Error('請輸入 Midas Gen API 網址（預設 https://moa-engineers.midasit.com:443/gen）。');
  if (!cleanKey) throw new Error('請輸入 Midas Gen 的 MAPI-Key（可於 Midas Gen 右上角 API Settings 取得）。');

  const argument: Record<string, unknown> = {
    TABLE_NAME: 'BeamForce',
    TABLE_TYPE: 'BEAMFORCE',
    UNIT: { FORCE: 'TONF', DIST: 'M' },
    STYLES: { FORMAT: 'Fixed', PLACE: 4 },
    COMPONENTS: [
      'Elem',
      'Load',
      'Part',
      'Axial',
      'Shear-y',
      'Shear-z',
      'Torsion',
      'Moment-y',
      'Moment-z',
    ],
  };
  const filteredCases = loadCaseNames.map((s) => s.trim()).filter(Boolean);
  if (filteredCases.length > 0) {
    argument.LOAD_CASE_NAMES = filteredCases;
  }

  try {
    const res = await fetch(`${cleanBase}/post/TABLE`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'MAPI-Key': cleanKey,
      },
      body: JSON.stringify({ Argument: argument }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Midas API 回應錯誤 (${res.status})：${errText.slice(0, 200) || res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        '瀏覽器因跨網域安全原則 (CORS) 無法直接呼叫 Midas API。請點擊下方「下載 midas_force_extractor.py」於本機執行，即可透過 Python 直接擷取梁柱內力並匯入 FrameScope。'
      );
    }
    throw err;
  }
}

export function generateMidasForceTemplateCsv(model: StructuralModel): string {
  const sampleBeams = model.frames.filter((f) => f.type === 'beam').slice(0, 3);
  const sampleCols = model.frames.filter((f) => f.type === 'column').slice(0, 3);
  const targets = [...sampleBeams, ...sampleCols];
  const header = 'Elem,Load,Part,Axial(tonf),Shear-y(tonf),Shear-z(tonf),Torsion(tonf*m),Moment-y(tonf*m),Moment-z(tonf*m)';
  const rows: string[] = [header];

  if (targets.length === 0) {
    rows.push('1,gLCB1,I,0.0,0.0,18.5,0.0,-32.4,0.0');
    rows.push('1,gLCB1,1/2,0.0,0.0,0.0,0.0,19.8,0.0');
    rows.push('1,gLCB1,J,0.0,0.0,-18.5,0.0,-32.4,0.0');
    return rows.join('\n');
  }

  for (const fr of targets) {
    if (fr.type === 'beam') {
      rows.push(`${fr.id},1.2D+1.6L,I,0.0,0.0,22.4,0.0,-38.6,0.0`);
      rows.push(`${fr.id},1.2D+1.6L,1/2,0.0,0.0,0.0,0.0,24.2,0.0`);
      rows.push(`${fr.id},1.2D+1.6L,J,0.0,0.0,-22.4,0.0,-38.6,0.0`);
    } else {
      rows.push(`${fr.id},1.2D+1.0L+1.0EQX,I,-215.0,6.2,14.8,0.0,28.5,11.4`);
      rows.push(`${fr.id},1.2D+1.0L+1.0EQX,1/2,-210.0,6.2,14.8,0.0,4.2,1.8`);
      rows.push(`${fr.id},1.2D+1.0L+1.0EQX,J,-205.0,6.2,14.8,0.0,-24.6,-9.8`);
    }
  }
  return rows.join('\n');
}

export const MIDAS_API_PYTHON_SCRIPT = `#!/usr/bin/env python3
"""
FrameScope <-> Midas Gen Open API 梁柱內力擷取工具 (midas_force_extractor.py)
支援 Midas Gen / Gen NX（需於 Midas Gen 開啟欲擷取且已執行分析的模型並取得 MAPI-Key）

安裝依賴:
    pip install requests

執行方式:
    python midas_force_extractor.py --key YOUR_MAPI_KEY
    # 若只擷取特定載重組合:
    python midas_force_extractor.py --key YOUR_MAPI_KEY --cases "gLCB1(max)" "gLCB2(max)"
"""

import argparse
import csv
import json
import sys
import requests

DEFAULT_BASE_URL = "https://moa-engineers.midasit.com:443/gen"


def fetch_beam_forces(base_url: str, mapi_key: str, load_cases: list[str] | None = None):
    url = f"{base_url.rstrip('/')}/post/TABLE"
    headers = {
        "Content-Type": "application/json",
        "MAPI-Key": mapi_key.strip(),
    }
    argument = {
        "TABLE_NAME": "BeamForce",
        "TABLE_TYPE": "BEAMFORCE",
        "UNIT": {"FORCE": "TONF", "DIST": "M"},
        "STYLES": {"FORMAT": "Fixed", "PLACE": 4},
        "COMPONENTS": [
            "Elem",
            "Load",
            "Part",
            "Axial",
            "Shear-y",
            "Shear-z",
            "Torsion",
            "Moment-y",
            "Moment-z",
        ],
    }
    if load_cases:
        argument["LOAD_CASE_NAMES"] = load_cases

    resp = requests.post(url, headers=headers, json={"Argument": argument}, timeout=120)
    resp.raise_for_status()
    return resp.json()


def main():
    parser = argparse.ArgumentParser(description="從 Midas Gen Open API 擷取梁、柱內力表供 FrameScope 匯入")
    parser.add_argument("--key", required=True, help="Midas Gen MAPI-Key（於 Midas Gen API Settings 取得）")
    parser.add_argument("--url", default=DEFAULT_BASE_URL, help=f"Midas API URL (預設: {DEFAULT_BASE_URL})")
    parser.add_argument("--cases", nargs="*", default=None, help="選填：指定載重工況/組合名稱，例如 gLCB1(max)")
    parser.add_argument("--out", default="midas_beam_column_forces.csv", help="輸出 CSV 檔名")
    parser.add_argument("--json-out", default="", help="選填：同時儲存原始 JSON 檔名")
    args = parser.parse_args()

    print(f"[FrameScope] 正在向 {args.url} 請求 Beam & Column 內力表 (BEAMFORCE)...")
    payload = fetch_beam_forces(args.url, args.key, args.cases)

    block = None
    for val in payload.values():
        if isinstance(val, dict) and "HEAD" in val and "DATA" in val:
            block = val
            break

    if not block:
        print("錯誤：API 回傳中沒有 BEAMFORCE 表格，請確認 Midas Gen 模型已完成分析 (Perform Analysis)。", file=sys.stderr)
        print(json.dumps(payload, ensure_ascii=False, indent=2)[:800], file=sys.stderr)
        sys.exit(1)

    head = block["HEAD"]
    data = block["DATA"]
    force_unit = block.get("FORCE", "TONF")
    dist_unit = block.get("DIST", "M")

    # 標註單位於標題列，讓 FrameScope 自動辨識正確單位系統
    labeled_head = [
        f"{h}({force_unit}*{dist_unit})" if any(k in h.lower() for k in ("moment", "torsion"))
        else f"{h}({force_unit})" if any(k in h.lower() for k in ("axial", "shear"))
        else h
        for h in head
    ]

    with open(args.out, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(labeled_head)
        writer.writerows(data)

    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as jf:
            json.dump(payload, jf, ensure_ascii=False, indent=2)

    elems = {row[head.index("Elem")] for row in data} if "Elem" in head else set()
    loads = {row[head.index("Load")] for row in data} if "Load" in head else set()
    print(f"成功！共擷取 {len(data)} 筆內力資料（涵蓋 {len(elems)} 根梁/柱元素、{len(loads)} 組工況）。")
    print(f"已儲存至：{args.out}（請拖放至 FrameScope 即可疊加至目前的 .mgn 模型）")


if __name__ == "__main__":
    main()
`;

