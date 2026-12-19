import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { APP_VERSION } from '../../../config/version';
import {
  buildEngineeringCoverPage,
  buildEngineeringFooter,
  buildEngineeringHeader,
  buildEngineeringSectionProps,
  createWordMath,
} from '../../../utils/engineeringDocxEngine';
import {
  getEffectiveInternalJoint,
  getSupportRestraints,
  getUdlInterval,
  pickDiagramAnnotationIndices,
} from '../engine/femEngine';
import { cleanZero, fmtNum } from '../engine/matrixMath';
import { getLoadDisplayLabel } from '../engine/symbolicLoad';
import {
  DEFAULT_TRUSS_CASTIGLIANO_CONFIG,
  solveTrussGeneralizedCastigliano,
  type TrussCastiglianoConfig,
} from '../engine/trussCastiglianoSolver';
import { solveFrameGeneralizedCastigliano } from '../engine/frameCastiglianoSolver';
import {
  buildInfluenceLineExportBundle,
  type FrameInfluenceExportItem,
  type FrameInfluenceExportSelection,
} from './influenceLineExport';
import type {
  DirectStiffnessDerivation,
  ForceEnergyDerivation,
  FrameAnalysisResult,
  FrameSolutionMethod,
  LoadDirection,
  MatrixStiffnessDerivation,
  MemberEndRelease,
  MemberFemStepDetail,
  MomentDistributionDerivation,
  PolySegment,
  QueryDof,
  RedundantSpec,
  SlopeDeflectionDerivation,
  SupportType,
  SymmetryHalfSolution,
} from '../types/frame';

export interface FrameExportMethodMeta {
  id: FrameSolutionMethod;
  label: string;
  group: '位移法' | '力法／能量法' | '桁架專法';
  shortDesc: string;
}

export const FRAME_EXPORT_METHODS: FrameExportMethodMeta[] = [
  {
    id: 'slope_deflection',
    label: '傾角變位法',
    group: '位移法',
    shortDesc: '固端彎矩、傾角變位方程式、節點／側移平衡解聯立',
  },
  {
    id: 'moment_distribution',
    label: '綜合彎矩分配法',
    group: '位移法',
    shortDesc: '勁度分配係數 DF/COF、綜合分配聯立式與完整分配表',
  },
  {
    id: 'direct_stiffness',
    label: '直接勁度法',
    group: '位移法',
    shortDesc: '靜力濃縮、單位變位勁度推導、總勁度矩陣與疊加表',
  },
  {
    id: 'matrix_stiffness',
    label: '傳統結構矩陣法',
    group: '位移法',
    shortDesc: '自由度編號、局部／整體轉換參數與 [Kff]{Df}={Pf}',
  },
  {
    id: 'consistent_deformation',
    label: '諧合變位法',
    group: '力法／能量法',
    shortDesc: '基本結構與贅力、M₀/mᵢ 函數、柔度矩陣 [δ] 與積分明細',
  },
  {
    id: 'least_work',
    label: '最小功法',
    group: '力法／能量法',
    shortDesc: '總應變能 U、∂U/∂Xᵢ=0 最小功聯立式與最終彎矩',
  },
  {
    id: 'unit_load',
    label: '單位力法',
    group: '力法／能量法',
    shortDesc: '指定節點變位虛力彎矩 m̄(x)、逐桿虛功積分與檢核',
  },
  {
    id: 'castigliano',
    label: '卡氏第二定理',
    group: '力法／能量法',
    shortDesc: '彎矩偏導數 ∂M/∂Q、應變能微分積分明細與檢核',
  },
  {
    id: 'truss_joints',
    label: '節點法',
    group: '桁架專法',
    shortDesc: '桁架零力桿辨識、逐點 ΣFx=0 / ΣFy=0 平衡求解與軸力總表',
  },
  {
    id: 'truss_sections',
    label: '剖面法',
    group: '桁架專法',
    shortDesc: '剖面切斷自由體、力矩中心選取、獨立平衡方程與軸力總表',
  },
  {
    id: 'truss_loop',
    label: '迴路法',
    group: '桁架專法',
    shortDesc: '獨立封閉迴路分解、靜不定自平衡迴路柔度法與閉合檢核',
  },
  {
    id: 'truss_castigliano',
    label: '廣義卡二定理',
    group: '力法／能量法',
    shortDesc: '梁／剛架／桁架廣義卡二定理：支承變位、斷面溫差梯度、均勻溫升與製作誤差求解',
  },
];

export interface DiagramImageAsset {
  title: string;
  data: Uint8Array;
  width: number;
  height: number;
}

export interface FrameWordExportOptions {
  result: FrameAnalysisResult;
  selectedMethods: FrameSolutionMethod[];
  includeSummary: boolean;
  includeSymmetry: boolean;
  includeDiagrams?: boolean;
  includeInfluenceLines?: boolean;
  influenceLineSelection?: FrameInfluenceExportSelection;
  influenceLineItems?: FrameInfluenceExportItem[];
  diagramImages?: DiagramImageAsset[];
  stepImages?: Record<string, DiagramImageAsset>;
  castiglianoConfig?: TrussCastiglianoConfig;
  documentTitle?: string;
}

export type FrameWordPreviewBlock =
  | { kind: 'title'; text: string }
  | { kind: 'subtitle'; text: string }
  | { kind: 'h1'; text: string; pageBreakBefore?: boolean }
  | { kind: 'h2'; text: string }
  | { kind: 'body'; text: string; bold?: boolean; color?: string; indent?: number }
  | { kind: 'formula'; text: string; label?: string }
  | { kind: 'warning'; text: string }
  | { kind: 'callout'; text: string; variant: 'note' | 'warning' }
  | {
      kind: 'table';
      headers: string[];
      rows: string[][];
      compact?: boolean;
      highlightLastRow?: boolean;
    }
  | { kind: 'image'; title?: string; data: Uint8Array; width: number; height: number }
  | { kind: 'footer'; text: string };

export interface FrameWordPreviewResult {
  title: string;
  fileName: string;
  selectedLabels: string;
  blocks: FrameWordPreviewBlock[];
  diagramImages: DiagramImageAsset[];
  stepImages: Record<string, DiagramImageAsset>;
  influenceLineItems: FrameInfluenceExportItem[];
}

const previewBlockMap = new WeakMap<Paragraph | Table, FrameWordPreviewBlock>();

function tagPreview<T extends Paragraph | Table>(node: T, block: FrameWordPreviewBlock): T {
  previewBlockMap.set(node, block);
  return node;
}

const FONT_ZH = 'Microsoft JhengHei';
const FONT_MONO = 'Consolas';

const SUPPORT_LABELS: Record<SupportType, string> = {
  free: '自由節點',
  fixed: '水平固定端 (Rx,Ry,Mz)',
  fixed_y: '垂直固定端 (Rx,Ry,Mz)',
  pin: '鉸支承 (Rx,Ry)',
  roller_x: '水平滾支 (Ry)',
  roller_y: '垂直滾支 (Rx)',
  guided_x: '水平滑動固定 (Ry,Mz)',
  guided_y: '垂直滑動固定 (Rx,Mz)',
};

const RELEASE_LABELS: Record<MemberEndRelease, string> = {
  rigid: '剛接',
  semi_rigid: '半剛接 (旋轉彈簧)',
  hinge: '內鉸 (M=0)',
  roller: '內滾 (N,M=0)',
  slide_shear: '剪力滑接 (V=0)',
  slide_axial: '軸向滑接 (N=0)',
};

const LOAD_DIR_LABELS: Record<LoadDirection, string> = {
  global_y: '垂直向下 (-Y，沿桿長)',
  global_y_proj: '垂直向下 (-Y，水平投影)',
  global_x: '水平向右 (+X，沿桿長)',
  global_x_proj: '水平向右 (+X，垂直投影)',
  local_perp: '垂直桿軸',
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '(': '⁽',
  ')': '⁾',
  i: 'ⁱ',
  n: 'ⁿ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
};

function extractBracedGroup(src: string, startBraceIdx: number): { content: string; endIdx: number } | null {
  if (src[startBraceIdx] !== '{') return null;
  let depth = 0;
  for (let i = startBraceIdx; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return {
          content: src.slice(startBraceIdx + 1, i),
          endIdx: i,
        };
      }
    }
  }
  return null;
}

function replaceCommand2(
  src: string,
  cmd: string,
  formatter: (a: string, b: string) => string
): string {
  let out = src;
  let guard = 0;
  while (guard++ < 80) {
    const idx = out.indexOf(cmd);
    if (idx === -1) break;
    let pos = idx + cmd.length;
    while (pos < out.length && out[pos] === ' ') pos++;
    const g1 = extractBracedGroup(out, pos);
    if (!g1) break;
    let pos2 = g1.endIdx + 1;
    while (pos2 < out.length && out[pos2] === ' ') pos2++;
    const g2 = extractBracedGroup(out, pos2);
    if (!g2) break;
    out = out.slice(0, idx) + formatter(g1.content, g2.content) + out.slice(g2.endIdx + 1);
  }
  return out;
}

function replaceCommand1(src: string, cmd: string, formatter: (a: string) => string): string {
  let out = src;
  let guard = 0;
  while (guard++ < 80) {
    const idx = out.indexOf(cmd);
    if (idx === -1) break;
    let pos = idx + cmd.length;
    while (pos < out.length && out[pos] === ' ') pos++;
    const g1 = extractBracedGroup(out, pos);
    if (!g1) break;
    out = out.slice(0, idx) + formatter(g1.content) + out.slice(g1.endIdx + 1);
  }
  return out;
}

function toSuper(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean === '*') return '*';
  if (clean === '0*') return '⁰*';
  if ([...clean].every((ch) => SUPERSCRIPT_MAP[ch] !== undefined)) {
    return [...clean].map((ch) => SUPERSCRIPT_MAP[ch]).join('');
  }
  return clean.length === 1 ? `^${clean}` : `^(${clean})`;
}

function toSub(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if ([...clean].every((ch) => SUBSCRIPT_MAP[ch] !== undefined)) {
    return [...clean].map((ch) => SUBSCRIPT_MAP[ch]).join('');
  }
  return `_${clean}`;
}

/**
 * Converts LaTeX expressions emitted by the frame solvers into clean, readable
 * Unicode math text for Word documents, guaranteeing no raw `\` commands leak.
 */
export function latexToReadableText(tex: string): string {
  if (!tex) return '';
  let s = tex.trim();
  if (s.startsWith('$$') && s.endsWith('$$')) s = s.slice(2, -2);
  else if (s.startsWith('$') && s.endsWith('$')) s = s.slice(1, -1);

  // Convert \begin{cases} ... \end{cases} into readable piecewise form: "expr1 (cond1)；expr2 (cond2)"
  s = s.replace(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/g, (_, body: string) => {
    const rows = body
      .split(/\\\\/)
      .map((row) => row.trim())
      .filter(Boolean)
      .map((row) => {
        const parts = row.split('&').map((p) => p.trim());
        if (parts.length >= 2) {
          const expr = parts[0].replace(/[,，;；]\s*$/, '').trim();
          const cond = parts.slice(1).join(' ').trim();
          return cond ? `${expr} (${cond})` : expr;
        }
        return parts[0];
      });
    return rows.join('；');
  });

  // Convert matrix & alignment environments cleanly
  s = s
    .replace(/\\begin\{[bp]matrix\}/g, '[ ')
    .replace(/\\end\{[bp]matrix\}/g, ' ]')
    .replace(/\\begin\{vmatrix\}/g, '| ')
    .replace(/\\end\{vmatrix\}/g, ' |')
    .replace(/\\begin\{matrix\}/g, '[ ')
    .replace(/\\end\{matrix\}/g, ' ]')
    .replace(/\\begin\{array\}\{[^}]*\}/g, '[ ')
    .replace(/\\end\{array\}/g, ' ]')
    .replace(/\\begin\{[a-zA-Z*]+\}/g, '')
    .replace(/\\end\{[a-zA-Z*]+\}/g, '')
    .replace(/\s*&\s*/g, ', ');

  // Strip structural display wrappers & delimiter sizing modifiers (using (?![A-Za-z]) so _ does not break matching)
  s = s
    .replace(/\\(?:left|right)\./g, '')
    .replace(/\\(?:left|right|Big[lr]?|big[lr]?|Bigg[lr]?|bigg[lr]?)(?![A-Za-z])/g, '')
    .replace(/\\(?:displaystyle|textstyle|scriptstyle|limits|nolimits)(?![A-Za-z])/g, '')
    .replace(/\\qquad(?![A-Za-z])/g, '   ')
    .replace(/\\quad(?![A-Za-z])/g, '  ')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\\\/g, ' ； ');

  // Handle \underbrace{A}_{B}
  let guard = 0;
  while (s.includes('\\underbrace') && guard++ < 30) {
    const idx = s.indexOf('\\underbrace');
    const g1 = extractBracedGroup(s, idx + '\\underbrace'.length);
    if (!g1) break;
    let endIdx = g1.endIdx;
    let label = '';
    if (s[endIdx + 1] === '_' && s[endIdx + 2] === '{') {
      const g2 = extractBracedGroup(s, endIdx + 2);
      if (g2) {
        label = g2.content;
        endIdx = g2.endIdx;
      }
    }
    const replacement = label ? `${g1.content} [${label}]` : g1.content;
    s = s.slice(0, idx) + replacement + s.slice(endIdx + 1);
  }

  // Unwrap text/style single-argument commands before and after fractions
  const unwrapTextCommands = (src: string): string => {
    let out = src;
    out = replaceCommand1(out, '\\text', (a) => a);
    out = replaceCommand1(out, '\\mathrm', (a) => a);
    out = replaceCommand1(out, '\\mathbf', (a) => a);
    out = replaceCommand1(out, '\\boldsymbol', (a) => a);
    out = replaceCommand1(out, '\\mathit', (a) => a);
    out = replaceCommand1(out, '\\textbf', (a) => a);
    out = replaceCommand1(out, '\\operatorname', (a) => a);
    out = replaceCommand1(out, '\\boxed', (a) => `[ ${a} ]`);
    out = replaceCommand1(out, '\\sqrt', (a) => `√(${a})`);
    out = replaceCommand1(out, '\\bar', (a) => `${a}̄`);
    out = replaceCommand1(out, '\\overline', (a) => `${a}̄`);
    out = replaceCommand1(out, '\\hat', (a) => `${a}̂`);
    out = replaceCommand1(out, '\\vec', (a) => `${a}⃗`);
    return out;
  };
  s = unwrapTextCommands(s);

  // Handle fractions
  const formatFrac = (num: string, den: string): string => {
    const n = num.trim();
    const d = den.trim();
    const simpleN = /^[A-Za-z0-9._\\]+$/.test(n) ? n : `(${n})`;
    const simpleD = /^[A-Za-z0-9._\\]+$/.test(d) ? d : `(${d})`;
    return `${simpleN}/${simpleD}`;
  };
  s = replaceCommand2(s, '\\dfrac', formatFrac);
  s = replaceCommand2(s, '\\tfrac', formatFrac);
  s = replaceCommand2(s, '\\frac', formatFrac);
  s = unwrapTextCommands(s);

  // Replace Greek letters, arrows & math operators (use (?![A-Za-z]) because \b fails before underscore _!)
  const symbolMap: Array<[RegExp, string]> = [
    [/\\theta(?![A-Za-z])/g, 'θ'],
    [/\\Delta(?![A-Za-z])/g, 'Δ'],
    [/\\delta(?![A-Za-z])/g, 'δ'],
    [/\\psi(?![A-Za-z])/g, 'ψ'],
    [/\\alpha(?![A-Za-z])/g, 'α'],
    [/\\beta(?![A-Za-z])/g, 'β'],
    [/\\gamma(?![A-Za-z])/g, 'γ'],
    [/\\phi(?![A-Za-z])/g, 'φ'],
    [/\\varphi(?![A-Za-z])/g, 'φ'],
    [/\\lambda(?![A-Za-z])/g, 'λ'],
    [/\\mu(?![A-Za-z])/g, 'μ'],
    [/\\sigma(?![A-Za-z])/g, 'σ'],
    [/\\varepsilon(?![A-Za-z])/g, 'ε'],
    [/\\epsilon(?![A-Za-z])/g, 'ε'],
    [/\\kappa(?![A-Za-z])/g, 'κ'],
    [/\\pi(?![A-Za-z])/g, 'π'],
    [/\\omega(?![A-Za-z])/g, 'ω'],
    [/\\Omega(?![A-Za-z])/g, 'Ω'],
    [/\\Sigma(?![A-Za-z])/g, 'Σ'],
    [/\\sum(?![A-Za-z])/g, 'Σ'],
    [/\\int(?![A-Za-z])/g, '∫'],
    [/\\partial(?![A-Za-z])/g, '∂'],
    [/\\perp(?![A-Za-z])/g, '⊥'],
    [/\\parallel(?![A-Za-z])/g, '∥'],
    [/\\times(?![A-Za-z])/g, '×'],
    [/\\cdot(?![A-Za-z])/g, '·'],
    [/\\pm(?![A-Za-z])/g, '±'],
    [/\\mp(?![A-Za-z])/g, '∓'],
    [/\\leq?(?![A-Za-z])/g, '≤'],
    [/\\geq?(?![A-Za-z])/g, '≥'],
    [/\\neq?(?![A-Za-z])/g, '≠'],
    [/\\approx(?![A-Za-z])/g, '≈'],
    [/\\equiv(?![A-Za-z])/g, '≡'],
    [/\\implies(?![A-Za-z])/g, '⇒'],
    [/\\Rightarrow(?![A-Za-z])/g, '⇒'],
    [/\\iff(?![A-Za-z])/g, '⇔'],
    [/\\rightarrow(?![A-Za-z])/g, '→'],
    [/\\leftarrow(?![A-Za-z])/g, '←'],
    [/\\uparrow(?![A-Za-z])/g, '↑'],
    [/\\downarrow(?![A-Za-z])/g, '↓'],
    [/\\circlearrowright(?![A-Za-z])/g, '↻'],
    [/\\circlearrowleft(?![A-Za-z])/g, '↺'],
    [/\\to(?![A-Za-z])/g, '→'],
    [/\\in(?![A-Za-z])/g, '∈'],
    [/\\infty(?![A-Za-z])/g, '∞'],
    [/\\circ(?![A-Za-z])/g, '°'],
    [/\\(?:cdots|ldots|dots)(?![A-Za-z])/g, '…'],
    [/\\cos(?![A-Za-z])/g, 'cos'],
    [/\\sin(?![A-Za-z])/g, 'sin'],
    [/\\tan(?![A-Za-z])/g, 'tan'],
    [/\\\{/g, '{'],
    [/\\\}/g, '}'],
    [/\\%/g, '%'],
  ];
  for (const [re, rep] of symbolMap) {
    s = s.replace(re, rep);
  }

  // Convert braced superscripts and subscripts
  guard = 0;
  while (s.includes('^{') && guard++ < 80) {
    const idx = s.indexOf('^{');
    const g = extractBracedGroup(s, idx + 1);
    if (!g) break;
    s = s.slice(0, idx) + toSuper(g.content) + s.slice(g.endIdx + 1);
  }
  guard = 0;
  while (s.includes('_{') && guard++ < 80) {
    const idx = s.indexOf('_{');
    const g = extractBracedGroup(s, idx + 1);
    if (!g) break;
    s = s.slice(0, idx) + toSub(g.content) + s.slice(g.endIdx + 1);
  }

  // Single-character ^x and _x
  s = s.replace(/\^([0-9+*-])/g, (_, ch: string) => toSuper(ch));
  s = s.replace(/_([0-9])/g, (_, ch: string) => toSub(ch));

  // Safety net: remove any remaining unrecognized \command or stray backslash, clean braces & extra spaces
  s = s
    .replace(/\\[A-Za-z]+/g, '')
    .replace(/\\/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s;
}

/**
 * Sanitizes general Word paragraph / table text so any embedded LaTeX commands
 * (e.g., \theta_C, \Delta_{Cx}, \rightarrow, \begin{cases}) are converted to clean Unicode
 * while preserving leading indentation spaces and plain prose.
 */
function sanitizeWordText(text: string): string {
  if (!text) return '';
  if (!text.includes('\\') && !text.includes('_{') && !text.includes('^{')) {
    return text;
  }
  const match = text.match(/^(\s*)([\s\S]*)$/);
  const leading = match ? match[1] : '';
  const body = match ? match[2] : text;
  return leading + latexToReadableText(body);
}

function makeTitle(text: string): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 40, after: 100 },
      children: [
        new TextRun({
          text: clean,
          bold: true,
          size: 32,
          color: '0F172A',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'title', text: clean }
  );
}

function makeSubtitle(text: string): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 180 },
      children: [
        new TextRun({
          text: clean,
          size: 18,
          color: '475569',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'subtitle', text: clean }
  );
}

function makeH1(text: string, pageBreakBefore = false): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      pageBreakBefore,
      spacing: { before: 260, after: 120 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 8, color: '1D4ED8', space: 4 },
      },
      children: [
        new TextRun({
          text: clean,
          bold: true,
          size: 26,
          color: '1E3A8A',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'h1', text: clean, pageBreakBefore }
  );
}

function makeH2(text: string): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 180, after: 80 },
      children: [
        new TextRun({
          text: clean,
          bold: true,
          size: 22,
          color: '1D4ED8',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'h2', text: clean }
  );
}

function makeBody(
  text: string,
  options?: { bold?: boolean; color?: string; indent?: number }
): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      spacing: { before: 40, after: 65 },
      indent: options?.indent ? { left: options.indent } : undefined,
      children: [
        new TextRun({
          text: clean,
          size: 19,
          bold: options?.bold,
          color: options?.color ?? '1E293B',
          font: FONT_ZH,
        }),
      ],
    }),
    {
      kind: 'body',
      text: clean,
      bold: options?.bold,
      color: options?.color,
      indent: options?.indent,
    }
  );
}

function makeFormula(text: string, label?: string): Paragraph {
  const cleanLabel = label ? sanitizeWordText(label) : undefined;
  const cleanText = latexToReadableText(text);
  const children: Array<TextRun | ReturnType<typeof createWordMath>> = [];
  if (cleanLabel) {
    children.push(
      new TextRun({
        text: `${cleanLabel}：`,
        bold: true,
        size: 18,
        color: '1E3A8A',
        font: FONT_ZH,
      })
    );
  }

  const trimmed = (text || '').trim();
  const isComplexMatrixOrMultiline =
    !trimmed ||
    /\\begin\{(bmatrix|pmatrix|matrix|vmatrix|cases|array|aligned)\}/.test(trimmed) ||
    trimmed.includes('\n');

  if (isComplexMatrixOrMultiline) {
    children.push(
      new TextRun({
        text: cleanText,
        size: 18,
        color: '0F172A',
        font: FONT_MONO,
      })
    );
  } else {
    children.push(createWordMath(trimmed));
  }

  return tagPreview(
    new Paragraph({
      spacing: { before: 55, after: 70 },
      indent: { left: 260 },
      shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
      border: {
        left: { style: BorderStyle.SINGLE, size: 12, color: '0284C7', space: 8 },
        top: { style: BorderStyle.SINGLE, size: 2, color: 'E2E8F0', space: 4 },
        bottom: { style: BorderStyle.SINGLE, size: 2, color: 'E2E8F0', space: 4 },
        right: { style: BorderStyle.SINGLE, size: 2, color: 'E2E8F0', space: 6 },
      },
      children,
    }),
    { kind: 'formula', text: cleanText, label: cleanLabel }
  );
}

function makeWarning(text: string): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      spacing: { before: 80, after: 100 },
      shading: { type: ShadingType.CLEAR, fill: 'FFFBEB' },
      border: {
        left: { style: BorderStyle.SINGLE, size: 12, color: 'D97706', space: 8 },
      },
      children: [
        new TextRun({
          text: `⚠ ${clean}`,
          size: 19,
          bold: true,
          color: 'B45309',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'warning', text: clean }
  );
}

function makeCallout(text: string, variant: 'note' | 'warning' = 'note'): Paragraph {
  if (variant === 'warning') return makeWarning(text);
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      spacing: { before: 80, after: 100 },
      shading: { type: ShadingType.CLEAR, fill: 'F5F3FF' },
      border: {
        left: { style: BorderStyle.SINGLE, size: 12, color: '7C3AED', space: 8 },
      },
      children: [
        new TextRun({
          text: clean,
          size: 19,
          color: '4C1D95',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'callout', text: clean, variant: 'note' }
  );
}

function makeImageParagraph(
  img: DiagramImageAsset,
  spacing: { before: number; after: number }
): Paragraph {
  return tagPreview(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing,
      border: {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1', space: 6 },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1', space: 6 },
        left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1', space: 6 },
        right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1', space: 6 },
      },
      children: [
        new ImageRun({
          type: 'png',
          data: img.data,
          transformation: {
            width: img.width,
            height: img.height,
          },
        }),
      ],
    }),
    {
      kind: 'image',
      title: img.title,
      data: img.data,
      width: img.width,
      height: img.height,
    }
  );
}

function makeFooterParagraph(text: string): Paragraph {
  const clean = sanitizeWordText(text);
  return tagPreview(
    new Paragraph({
      spacing: { before: 240, after: 40 },
      alignment: AlignmentType.RIGHT,
      children: [
        new TextRun({
          text: clean,
          size: 16,
          color: '64748B',
          font: FONT_ZH,
        }),
      ],
    }),
    { kind: 'footer', text: clean }
  );
}

function makeTable(
  headers: string[],
  rows: string[][],
  options?: { compact?: boolean; highlightLastRow?: boolean }
): Table {
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const borders = { top: border, bottom: border, left: border, right: border };
  const fontSize = options?.compact ? 16 : 18;
  const padV = options?.compact ? 45 : 60;
  const padH = options?.compact ? 55 : 75;
  const cleanHeaders = headers.map((h) => sanitizeWordText(h));
  const cleanRows = rows.map((r) => r.map((cellText) => sanitizeWordText(cellText)));

  const headerRow = new TableRow({
    tableHeader: true,
    children: cleanHeaders.map(
      (h) =>
        new TableCell({
          borders,
          shading: { type: ShadingType.CLEAR, fill: '1E3A8A' },
          margins: { top: padV + 10, bottom: padV + 10, left: padH, right: padH },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  size: fontSize,
                  color: 'FFFFFF',
                  font: FONT_ZH,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = cleanRows.map((r, idx) => {
    const isLast = options?.highlightLastRow && idx === cleanRows.length - 1;
    const fill = isLast ? 'EFF6FF' : idx % 2 === 1 ? 'F8FAFC' : undefined;
    return new TableRow({
      children: r.map(
        (cellText, colIdx) =>
          new TableCell({
            borders,
            shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
            margins: { top: padV, bottom: padV, left: padH, right: padH },
            children: [
              new Paragraph({
                alignment: colIdx === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: cellText,
                    bold: isLast,
                    size: fontSize,
                    color: isLast ? '1E3A8A' : '0F172A',
                    font: FONT_ZH,
                  }),
                ],
              }),
            ],
          })
      ),
    });
  });

  return tagPreview(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [headerRow, ...dataRows],
    }),
    {
      kind: 'table',
      headers: cleanHeaders,
      rows: cleanRows,
      compact: options?.compact,
      highlightLastRow: options?.highlightLastRow,
    }
  );
}

function makeMatrixTable(
  rowLabels: string[],
  colLabels: string[],
  matrix: number[][],
  rhsLabel?: string,
  rhs?: number[],
  digits = 3
): Table {
  const headers = ['DOF / 項目', ...colLabels.map((c) => latexToReadableText(c))];
  if (rhsLabel && rhs) headers.push(rhsLabel);
  const rows = matrix.map((row, rIdx) => {
    const cells = [
      latexToReadableText(rowLabels[rIdx] ?? `${rIdx + 1}`),
      ...row.map((v) => fmtNum(cleanZero(v, 1e-8), digits)),
    ];
    if (rhsLabel && rhs) {
      cells.push(fmtNum(cleanZero(rhs[rIdx] ?? 0, 1e-8), digits));
    }
    return cells;
  });
  return makeTable(headers, rows, { compact: headers.length > 6 });
}

function getUnits(result: FrameAnalysisResult) {
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  return { fUnit, mUnit };
}

function appendFemDerivationDetailsWord(
  children: Array<Paragraph | Table>,
  femDetails: MemberFemStepDetail[],
  mUnit: string,
  fUnit: string,
  opts?: { showShear?: boolean; ccwLocalSign?: boolean }
) {
  const activeDetails = femDetails.filter(
    (d) =>
      d.hasLoads ||
      d.releaseModified ||
      Math.abs(d.finalFemIJ) > 1e-6 ||
      Math.abs(d.finalFemJI) > 1e-6
  );
  const unloadedIds = femDetails
    .filter((d) => !activeDetails.some((a) => a.memberId === d.memberId))
    .map((d) => d.memberId);

  if (activeDetails.length === 0) {
    children.push(
      makeBody('各桿件均無跨內載重（僅受節點外力作用），所有桿端固端彎矩 FEM_ij = FEM_ji = 0。')
    );
    return;
  }

  for (const det of activeDetails) {
    const ij = `${det.startNodeId}${det.endNodeId}`;
    const ji = `${det.endNodeId}${det.startNodeId}`;
    const incNote = det.isInclined
      ? `，cosα = ${fmtNum(det.cos, 4)}，sinα = ${fmtNum(det.sin, 4)}`
      : '';
    children.push(
      makeBody(
        `▸ 桿件 ${det.memberId}（${det.startNodeId}→${det.endNodeId}，L = ${fmtNum(det.length, 3)} m${incNote}）— ${det.boundaryLabel}`,
        { bold: true }
      )
    );

    if (det.loadSteps.length > 0) {
      det.loadSteps.forEach((ls, idx) => {
        children.push(
          makeBody(
            `${det.loadSteps.length > 1 ? `(${idx + 1}) 基準載重項：` : '基準載重條件：'}${ls.label}`,
            { indent: 180 }
          )
        );
        if (ls.projectionLatex) {
          children.push(makeFormula(ls.projectionLatex, '橫向載重投影'));
        }
        children.push(
          makeFormula(ls.rawIJLatex, `基準 FEM_${ij}`),
          makeFormula(ls.rawJILatex, `基準 FEM_${ji}`)
        );
        if ((opts?.showShear || det.releaseModified) && ls.rawShearLatex) {
          children.push(makeFormula(ls.rawShearLatex, '基準固端剪力'));
        }
      });
    } else {
      children.push(
        makeBody(`本桿跨內無載重（雙端固接基準 FEM⁰_${ij} = FEM⁰_${ji} = 0）。`, { indent: 180 })
      );
    }

    if (det.loadSteps.length > 1 && det.rawSumIJLatex && det.rawSumJILatex) {
      children.push(
        makeBody('多載重線性疊加（雙端固接基準總和）：', { bold: true, indent: 180 }),
        makeFormula(det.rawSumIJLatex, `疊加 FEM⁰_${ij}`),
        makeFormula(det.rawSumJILatex, `疊加 FEM⁰_${ji}`)
      );
      if ((opts?.showShear || det.releaseModified) && det.rawSumShearLatex) {
        children.push(makeFormula(det.rawSumShearLatex, '疊加固端剪力'));
      }
    }

    if (det.releaseModified) {
      children.push(
        makeBody(`桿端釋放／鉸支凝縮修正：${det.releaseReason ?? ''}`, {
          bold: true,
          indent: 180,
        })
      );
      if (det.modIJLatex) children.push(makeFormula(det.modIJLatex, `修正 FEM*_${ij}`));
      if (det.modJILatex) children.push(makeFormula(det.modJILatex, `修正 FEM*_${ji}`));
      if (opts?.showShear && det.modShearLatex) {
        children.push(makeFormula(det.modShearLatex, '修正固端剪力'));
      }
    }

    if (opts?.ccwLocalSign) {
      const supFinal = det.releaseModified ? '^*' : '^0';
      children.push(
        makeFormula(
          `M_{${det.startNodeId}}^F = -FEM_{${ij}}${supFinal} = ${fmtNum(-det.finalFemIJ, 3)}\\;\\text{${mUnit}}, \\quad M_{${det.endNodeId}}^F = -FEM_{${ji}}${supFinal} = ${fmtNum(-det.finalFemJI, 3)}\\;\\text{${mUnit}}`,
          '局部座標 (CCW+)'
        ),
        makeFormula(
          `\\{f_{\\text{FEM}}\\}_{${det.memberId}} = [${fmtNum(det.finalNi, 3)},\\; ${fmtNum(det.finalVi, 3)},\\; ${fmtNum(-det.finalFemIJ, 3)},\\; ${fmtNum(det.finalNj, 3)},\\; ${fmtNum(det.finalVj, 3)},\\; ${fmtNum(-det.finalFemJI, 3)}]^T\\;(\\text{${fUnit}, ${mUnit}})`,
          '{f_FEM}'
        )
      );
    }
  }

  if (unloadedIds.length > 0) {
    children.push(
      makeBody(`其餘無跨內載重桿件（桿 ${unloadedIds.join('、')}）：固端彎矩 FEM_ij = FEM_ji = 0。`)
    );
  }
}

function appendSlopeDeflectionSection(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  sd: SlopeDeflectionDerivation,
  headingPrefix: string
) {
  const { fUnit, mUnit } = getUnits(result);
  children.push(makeH1(`${headingPrefix}傾角變位法（Slope-Deflection Method）`, true));

  if (!sd.applicable) {
    children.push(makeWarning(sd.warning ?? '本結構不適用傾角變位法。'));
    return;
  }

  children.push(
    makeH2('步驟 01：靜不定度、側移模態與基本未知數'),
    makeBody(
      `本題採用標準教材慣例（桿端順時鐘彎矩與順時鐘轉角為正），共計 ${sd.unknownSymbols.length} 個基本位移未知數，包含 ${sd.unknownSymbols.length - sd.swayModes.length} 個自由節點轉角與 ${sd.swayModes.length} 個獨立側移模態。`
    )
  );

  if (sd.unknownSymbols.length > 0) {
    children.push(
      makeTable(
        ['編號', '未知數符號', '物理意義'],
        sd.unknownSymbols.map((sym, i) => [
          String(i + 1),
          latexToReadableText(sym),
          sd.unknownDescriptions[i] ?? '',
        ])
      )
    );
  }
  if (sd.condensedNodes && sd.condensedNodes.length > 0) {
    children.push(
      makeBody('鉸接／零彎矩端不取轉角自由度（對應桿件改採傾角變位修正式）：', { bold: true }),
      ...sd.condensedNodes.map((cn) => makeBody(`• ${cn.reason}`, { indent: 220 }))
    );
  }

  children.push(
    makeH2('步驟 02：各桿件固端彎矩（FEM）計算過程（順時鐘為正）'),
    makeBody(
      '先鎖定各節點轉角與側移（θ_i = θ_j = ψ_ij = 0），逐桿列出雙端固接基準固端彎矩公式與數值代入過程（含外端鉸支／滾支、內鉸與滑接釋放修正 FEM* = FEM⁰_ij − ½ FEM⁰_ji）：'
    )
  );
  appendFemDerivationDetailsWord(children, sd.femDetails, mUnit, fUnit);
  children.push(
    makeTable(
      ['桿件', '起終節點', 'L (m)', 'I/I₀', `FEM_ij (${mUnit})`, `FEM_ji (${mUnit})`, '載重公式說明'],
      sd.memberEquations.map((eq) => [
        eq.memberId,
        `${eq.startNodeId}→${eq.endNodeId}`,
        fmtNum(eq.length, 2),
        eq.isAxial ? `軸力 (${fmtNum(eq.aRel ?? 1, 2)}A)` : eq.isRigid ? '∞ (剛性)' : fmtNum(eq.iRel, 2),
        fmtNum(eq.femIJ, 3),
        fmtNum(eq.femJI, 3),
        eq.femFormulaNote,
      ]),
      { compact: true }
    )
  );

  children.push(makeH2('步驟 03：各桿件傾角變位方程式'));
  if (
    sd.memberEquations.some(
      (eq) =>
        eq.isModifiedPinEquation ||
        eq.hingeMode === 'start_hinged' ||
        eq.hingeMode === 'end_hinged'
    )
  ) {
    children.push(
      makeFormula(
        'M_{ij} = FEM_{ij}^* + \\frac{3EI}{L}(\\theta_i - \\psi_{ij}), \\qquad M_{ji} = 0',
        '鉸接端修正式'
      )
    );
  }
  for (const eq of sd.memberEquations) {
    children.push(
      makeBody(
        `桿件 ${eq.memberId}（${eq.startNodeId}→${eq.endNodeId}，L=${fmtNum(eq.length, 2)} m，${
          eq.isAxial
            ? `軸力桿 ${fmtNum(eq.aRel ?? 1, 2)}A · 計 EA`
            : eq.isRigid
              ? 'EI=∞ 剛性桿'
              : `I=${fmtNum(eq.iRel, 2)}I₀`
        }${
          eq.isModifiedPinEquation &&
          (eq.hingeMode === 'start_hinged' || eq.hingeMode === 'end_hinged')
            ? '，採鉸端修正式 3EI/L'
            : ''
        }）：`,
        { bold: true }
      ),
      makeFormula(eq.eqIJLatex, `M_${eq.startNodeId}${eq.endNodeId}`),
      makeFormula(eq.eqJILatex, `M_${eq.endNodeId}${eq.startNodeId}`)
    );
  }

  children.push(makeH2('步驟 04：節點力矩平衡與側移平衡方程式'));
  for (const eq of sd.equilibriumEquations) {
    children.push(
      makeBody(eq.title, { bold: true }),
      makeFormula(eq.latex, '平衡式'),
      makeFormula(eq.expandedLatex, '代入展開')
    );
  }

  if (sd.unknownSymbols.length > 0 && sd.matrixA.length > 0) {
    children.push(makeH2('步驟 05：聯立方程式求解結果'));
    children.push(
      makeMatrixTable(
        sd.equilibriumEquations.map((e, i) => `式 ${i + 1}`),
        sd.unknownSymbols.map((s) => `EI₀·${s}`),
        sd.matrixA,
        '右端項 b',
        sd.vectorB,
        3
      )
    );
    children.push(
      makeTable(
        ['未知數', 'EI₀ × 未知數', '實際值（rad 或 m）'],
        sd.unknownSymbols.map((sym, i) => [
          latexToReadableText(sym),
          fmtNum(sd.unknownValuesEI[i] ?? 0, 4),
          (sd.unknownValuesActual[i] ?? 0).toExponential(4),
        ])
      )
    );
  }

  children.push(makeH2('步驟 06：回代求最終桿端彎矩（順時鐘為正）'));
  children.push(
    makeTable(
      ['桿件', '節點 i → j', `M_ij (${mUnit}, ↻+)`, `M_ji (${mUnit}, ↻+)`],
      sd.memberEquations.map((eq) => [
        eq.memberId,
        `${eq.startNodeId} → ${eq.endNodeId}`,
        fmtNum(eq.finalMIJ, 3),
        fmtNum(eq.finalMJI, 3),
      ])
    )
  );
}

function appendMomentDistributionSection(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  md: MomentDistributionDerivation,
  headingPrefix: string
) {
  const { fUnit, mUnit } = getUnits(result);
  children.push(makeH1(`${headingPrefix}綜合彎矩分配法（Synthetic Moment Distribution）`, true));

  if (!md.applicable) {
    children.push(makeWarning(md.warning ?? '本結構不適用綜合彎矩分配法。'));
    return;
  }

  children.push(
    makeH2('步驟 01：計算各桿勁度比（K）、分配係數（μ / DF）與傳遞係數（COF）'),
    makeBody(
      '綜合彎矩分配法先在表內取「出發點」依分配係數 μ 假設近端分配彎矩（ΣD.M），乘以 COF 傳遞至遠端（ΣC.O.M），再利用出發點彎矩平衡逐步倒推至「到達點」填滿符號表，最後由到達點平衡求解未知數。'
    )
  );

  const stiffRows: string[][] = [];
  for (const jt of md.jointStiffnessTable) {
    for (const m of jt.members) {
      stiffRows.push([
        jt.nodeId,
        m.isSpring ? '旋轉彈簧' : `${m.memberId} (${jt.nodeId}→${m.farNodeId})`,
        m.stiffnessFormula,
        m.isRigid ? '∞' : fmtNum(m.stiffnessFactor, 4),
        fmtNum(m.df, 4),
        fmtNum(m.cof, 2),
      ]);
    }
  }
  if (stiffRows.length > 0) {
    children.push(
      makeTable(['節點', '桿端 / 彈簧', '相對勁度公式', 'K_rel', 'DF (μ)', 'COF'], stiffRows, {
        compact: true,
      })
    );
  }

  children.push(
    makeH2(
      md.swayParams.length > 0
        ? '步驟 02：計算固端彎矩 FEM⁰ 與側移固端彎矩代數式 FEM^Δ'
        : '步驟 02：計算各桿件固端彎矩 FEM⁰'
    ),
    makeBody(
      '先鎖住所有自由節點與側移自由度，逐桿列出外載重產生之固端彎矩計算式（含遠端真實鉸端釋放修正 FEM⁰* = FEM⁰_ij − ½ FEM⁰_ji）：'
    )
  );
  appendFemDerivationDetailsWord(children, md.femDetails, mUnit, fUnit);

  if (md.swayParams.length > 0) {
    for (const sp of md.swayParams) {
      children.push(makeBody(`側移固端彎矩計算過程 — ${sp.description}：`, { bold: true }));
      if (sp.memberSteps.length > 0) {
        children.push(
          makeBody('(1) 各側移桿件弦轉角與固端彎矩公式代入（兩端剛接採 -6EIψ/L，遠端凝縮鉸支採 -3EIψ/L）：')
        );
        for (const ms of sp.memberSteps) {
          children.push(
            makeBody(`• ${ms.memberLabel}（${ms.endConditionNote}），${latexToReadableText(ms.chordRotationLatex)}`, {
              indent: 220,
            }),
            makeFormula(ms.rawFemLatex)
          );
        }
        children.push(
          makeBody(`(2) 設定側移基準未知數 ${latexToReadableText(sp.symbol)} 並換算各桿端比例係數：`),
          makeFormula(sp.scaleReasonLatex ?? sp.relationLatex, '基準定義'),
          ...sp.memberSteps.map((ms) => makeFormula(ms.ratioLatex))
        );
      } else {
        children.push(makeFormula(sp.relationLatex, '參數定義'));
      }
      if (sp.swayFemLatex.length > 0) {
        children.push(
          makeTable(
            ['桿端', '側移固端彎矩表示式', '比例係數 φ'],
            sp.swayFemLatex.map((s) => [s.key, latexToReadableText(s.expr), fmtNum(s.phi, 4)]),
            { compact: true }
          )
        );
      }
    }
  }

  // Step 3: Symbolic 綜合彎矩分配表 + numbered arrow steps ① -> ⑧
  children.push(
    makeH2('步驟 03：綜合彎矩分配填表（出發點假設 ΣD.M → 近端分配、遠端傳遞 ΣC.O.M → 倒推至到達點）')
  );
  if (md.propagationSteps.length > 0) {
    children.push(
      makeBody(
        `取節點 ${md.originJointIds.join('、')} 為「出發點」，依近端分配與遠端傳遞關係逐步倒推至「到達點」節點 ${md.arrivalJointIds.join('、')}，先填滿下表所有符號欄位再求解：`
      )
    );

    if (md.columns.length > 0 && md.symbolicTableRows.length > 0) {
      const symHeaders = [
        '項目',
        ...md.columns.map((c) => (c.isSpring ? `${c.nodeId}(kθ)` : `${c.key}${c.isPinModified ? '*' : ''}`)),
      ];
      const symRows = md.symbolicTableRows.map((row) => [
        row.label,
        ...md.columns.map((c) => {
          const badge = row.cellBadges?.[c.key] ? `${row.cellBadges[c.key]} ` : '';
          if (row.textValues && row.textValues[c.key] !== undefined) {
            return `${badge}${latexToReadableText(row.textValues[c.key])}`;
          }
          const val = row.values?.[c.key];
          if (val === undefined) return '—';
          if (row.type === 'df') return fmtNum(val, 4);
          if (row.type === 'cof') return fmtNum(val, 2);
          return fmtNum(val, 3);
        }),
      ]);
      children.push(makeTable(symHeaders, symRows, { compact: true, highlightLastRow: true }));
    }

    for (const step of md.propagationSteps) {
      children.push(
        makeBody(`${step.arrowBadge} ${step.title}`, { bold: true }),
        makeBody(step.description, { indent: 180 })
      );
      for (const tex of step.formulasLatex) {
        children.push(makeFormula(tex, step.arrowBadge));
      }
    }
  } else {
    children.push(makeBody('本結構無自由轉動節點，不需進行節點彎矩分配與傳遞。'));
  }

  // Step 4: Arrival joint equilibrium (+ sway shear equilibrium) AFTER symbolic table
  children.push(
    makeH2(
      md.hasSway
        ? `步驟 04：由到達點（${md.arrivalJointIds.join('、') || '—'}）彎矩平衡與側移剪力平衡求解未知數`
        : `步驟 04：由到達點（${md.arrivalJointIds.join('、') || '—'}）彎矩平衡求解未知數`
    )
  );
  if (md.equations.length > 0) {
    for (const eq of md.equations) {
      children.push(
        makeBody(eq.title, { bold: true }),
        makeFormula(eq.symbolicLatex, '平衡式'),
        makeFormula(eq.expandedLatex, '化簡式')
      );
    }
    const solRows: string[][] = [
      ...md.seedVars.map((sv) => [
        latexToReadableText(sv.symbol),
        `出發點節點 ${sv.originJointId} 假設未知數`,
        `${fmtNum(sv.solvedValue, 4)} ${mUnit}`,
        latexToReadableText(sv.assignmentSummaryLatex),
      ]),
      ...md.swayParams.map((sp) => [
        latexToReadableText(sp.symbol),
        sp.description,
        `${fmtNum(sp.solvedS, 4)} ${mUnit}`,
        `${latexToReadableText(sp.swaySymbol)} = ${sp.solvedDelta.toExponential(4)} m`,
      ]),
    ];
    if (solRows.length > 0) {
      children.push(makeTable(['未知數', '說明', '求解數值', '對應分配 / 變位'], solRows, { compact: true }));
    }
  } else {
    children.push(makeBody('本結構無未知數需聯立求解，固端彎矩即為最終精確解。'));
  }

  // Step 5: Final substituted numerical 綜合彎矩分配總表 + joint balance check
  if (md.columns.length > 0 && md.tableRows.length > 0) {
    children.push(
      makeH2('步驟 05：代回綜合彎矩分配表求最終桿端彎矩與平衡檢核'),
      makeBody('將步驟 04 求得之未知數代回符號表中各欄，即得各桿端最終彎矩：')
    );
    const headers = [
      '項目',
      ...md.columns.map((c) => (c.isSpring ? `${c.nodeId}(kθ)` : `${c.key}${c.isPinModified ? '*' : ''}`)),
    ];
    const rows = md.tableRows.map((row) => [
      row.label,
      ...md.columns.map((c) => {
        if (row.textValues && row.textValues[c.key] !== undefined) {
          return latexToReadableText(row.textValues[c.key]);
        }
        const val = row.values?.[c.key];
        if (val === undefined) return '—';
        if (row.type === 'df') return fmtNum(val, 4);
        if (row.type === 'cof') return fmtNum(val, 2);
        return fmtNum(val, 3);
      }),
    ]);
    children.push(makeTable(headers, rows, { compact: true, highlightLastRow: true }));
  }

  if (md.jointBalanceChecks.length > 0) {
    children.push(
      makeBody('節點彎矩平衡檢核：', { bold: true }),
      makeTable(
        ['節點', `桿端彎矩總和 ΣM (${mUnit})`, `外加節點彎矩 Mz (${mUnit})`, '不平衡殘差'],
        md.jointBalanceChecks.map((jc) => [
          jc.nodeId,
          fmtNum(jc.sumMoment, 4),
          fmtNum(jc.externalMomentCW, 4),
          fmtNum(jc.residual, 5),
        ])
      )
    );
  }

  // Step 6: Back-solve joint rotations & sway displacements from D_i and S_s
  children.push(
    makeH2('步驟 06：由各節點總分配彎矩 Dᵢ 與側移參數反求轉角與位移'),
    makeBody(
      '由各自由節點之總分配彎矩 Dᵢ = Σ(ΣD.M)ᵢⱼ 與勁度關係反求節點轉角與側移量（採修正勁度 K* = 3EI/L 凝縮之鉸端節點，則由桿端零彎矩條件 Mₚq = 0 回代求轉角）：'
    ),
    makeFormula(
      md.hasSway
        ? '\\theta_i^{\\text{CW}} = \\frac{D_i}{\\sum K_i}, \\qquad \\Delta_s = \\frac{S_s}{c_s\\,EI_0}, \\qquad \\theta_i^{\\text{CCW}} = -\\theta_i^{\\text{CW}}'
        : '\\theta_i^{\\text{CW}} = \\frac{D_i}{\\sum K_i}, \\qquad \\theta_i^{\\text{CCW}} = -\\theta_i^{\\text{CW}}',
      '反求公式'
    )
  );

  for (const step of md.displacementSteps) {
    children.push(makeBody(step.title, { bold: true }));
    if (step.description) {
      children.push(makeBody(step.description));
    }
    for (const tex of step.formulasLatex) {
      children.push(makeFormula(tex));
    }
  }

  if (result.nodes.length > 0) {
    const baseEI = result.model.baseEI;
    const dispRows = result.nodes.map((n) => {
      const d = md.nodalDisplacements[n.nodeId] ?? { ux: 0, uy: 0, theta: 0 };
      const thetaCW = Math.abs(-d.theta) < 1e-12 ? 0 : -d.theta;
      return [
        n.nodeId,
        `${fmtNum(d.ux * 1000, 3)}${Math.abs(d.ux) > 1e-9 ? (d.ux > 0 ? ' →' : ' ←') : ''}`,
        fmtNum(d.ux * baseEI, 3),
        `${fmtNum(d.uy * 1000, 3)}${Math.abs(d.uy) > 1e-9 ? (d.uy > 0 ? ' ↑' : ' ↓') : ''}`,
        fmtNum(d.uy * baseEI, 3),
        `${fmtNum(thetaCW, 6)}${Math.abs(thetaCW) > 1e-9 ? (thetaCW > 0 ? ' ↻' : ' ↺') : ''}`,
        fmtNum(thetaCW * baseEI, 3),
      ];
    });
    children.push(
      makeTable(
        ['節點', 'uₓ (mm)', 'EI₀·uₓ', 'uᵧ (mm)', 'EI₀·uᵧ', 'θ (rad, ↻+)', 'EI₀·θ'],
        dispRows,
        { compact: true }
      )
    );
  }
}

function appendDirectStiffnessSection(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  ds: DirectStiffnessDerivation,
  headingPrefix: string
) {
  const { fUnit, mUnit } = getUnits(result);
  children.push(makeH1(`${headingPrefix}直接勁度法（Direct Stiffness Method）`, true));

  if (!ds.applicable) {
    children.push(makeWarning(ds.warning ?? '本結構不適用直接勁度法。'));
    return;
  }

  children.push(
    makeH2('步驟 01：靜力濃縮與獨立自由度（DOF）定義'),
    makeBody(
      `忽略軸向變形後，經零彎矩節點靜力濃縮，共選定 ${ds.dofs.length} 個獨立位移自由度（轉角順時鐘為正）。`
    )
  );

  if (ds.condensedNodes.length > 0) {
    children.push(
      makeBody('靜力濃縮節點說明：', { bold: true }),
      ...ds.condensedNodes.map((cn) => makeBody(`• 節點 ${cn.nodeId}：${cn.reason}`, { indent: 220 }))
    );
  }
  if (ds.modifiedMembers.length > 0) {
    children.push(
      makeTable(
        ['修正桿件', '勁度修正', '固端彎矩修正', '原因'],
        ds.modifiedMembers.map((mm) => [
          `${mm.memberId} (${mm.startNodeId}→${mm.endNodeId})`,
          mm.stiffnessNote,
          mm.femNote,
          mm.reason,
        ]),
        { compact: true }
      )
    );
  }

  children.push(
    makeH2('步驟 02：束制結構修正固端彎矩 FEM*、固端力 {P_F} 與等值節點力 {P} = {P₀} − {P_F}'),
    makeBody(
      '令獨立自由度 {D} = {0}（零彎矩鉸端保持自由轉動並採用修正固端彎矩 FEM* 與修正剪力 V*），先逐桿計算固端彎矩與剪力：'
    )
  );
  appendFemDerivationDetailsWord(children, ds.femDetails, mUnit, fUnit, {
    showShear: ds.swayModes.length > 0,
  });

  if (ds.dofs.length > 0) {
    children.push(makeBody('各獨立自由度固端束制力 P_F 與等值節點力 P = P₀ − P_F 組裝式：', { bold: true }));
    for (const d of ds.dofs) {
      if (d.pFLatex) children.push(makeFormula(d.pFLatex, `DOF D${d.index + 1} (P_F)`));
      if (d.pEqLatex) children.push(makeFormula(d.pEqLatex, `DOF D${d.index + 1} (P)`));
    }
    children.push(
      makeTable(
        ['DOF', '說明', `直接外力 P₀`, `固端束制力 P_F`, `等值載重 P`, '單位'],
        ds.dofs.map((d) => [
          latexToReadableText(d.symbol),
          d.description,
          fmtNum(d.p0, 3),
          fmtNum(d.pF, 3),
          fmtNum(d.pEq, 3),
          d.unitLabel,
        ]),
        { compact: true }
      )
    );

    children.push(makeH2('步驟 03：各單位變位勁度係數推導（[S] = EI₀[S̄]）'));
    for (const uc of ds.unitCases) {
      children.push(makeBody(`令 ${latexToReadableText(uc.symbol)} = 1，其餘自由度為 0（${uc.description}）：`, { bold: true }));
      if (uc.memberEffects.length > 0) {
        children.push(
          makeTable(
            ['桿件', 'm_ij / EI₀', 'm_ji / EI₀', '推導公式'],
            uc.memberEffects.map((me) => [
              `${me.memberId} (${me.startNodeId}→${me.endNodeId})`,
              fmtNum(me.mijEI, 4),
              fmtNum(me.mjiEI, 4),
              latexToReadableText(me.formulaNote),
            ]),
            { compact: true }
          )
        );
      }
      for (const sn of uc.springNotes) {
        children.push(makeBody(`• 彈簧貢獻：${latexToReadableText(sn)}`, { indent: 220 }));
      }
      for (const exp of uc.columnExplanations) {
        children.push(makeFormula(exp.exprLatex, `S(${exp.rowIndex + 1},${uc.dofIndex + 1})`));
      }
    }

    children.push(makeH2('步驟 04：總勁度矩陣 [S̄] 與位移求解 [S]{D} = {P}'));
    children.push(
      makeMatrixTable(
        ds.dofs.map((d) => d.symbol),
        ds.dofs.map((d) => d.symbol),
        ds.Sbar,
        `{P} (${fUnit} / ${mUnit})`,
        ds.P,
        4
      )
    );
    children.push(
      makeTable(
        ['自由度', 'EI₀ × D_j', '實際位移 D_j', '單位'],
        ds.dofs.map((d, i) => [
          latexToReadableText(d.symbol),
          fmtNum(ds.DEI[i] ?? 0, 4),
          (ds.DActual[i] ?? 0).toExponential(4),
          d.kind === 'rotation' ? 'rad (↻+)' : 'm',
        ])
      )
    );
  }

  children.push(makeH2('步驟 05：桿端彎矩疊加 M = FEM* + Σ m^(j) · D_j'));
  children.push(
    makeTable(
      ['桿件', '節點 i→j', `FEM*_ij`, `FEM*_ji`, `最終 M_ij (${mUnit})`, `最終 M_ji (${mUnit})`],
      ds.memberSuperposition.map((ms) => [
        ms.memberId,
        `${ms.startNodeId}→${ms.endNodeId}`,
        fmtNum(ms.femIJ, 3),
        fmtNum(ms.femJI, 3),
        fmtNum(ms.finalMIJ, 3),
        fmtNum(ms.finalMJI, 3),
      ])
    )
  );
}

function appendMatrixStiffnessSection(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  ms: MatrixStiffnessDerivation,
  headingPrefix: string
) {
  const { fUnit, mUnit } = getUnits(result);
  children.push(makeH1(`${headingPrefix}傳統結構矩陣法（Matrix Stiffness / FEM）`, true));

  children.push(
    makeH2('步驟 01：整體自由度編號與邊界條件'),
    makeBody(
      `總自由度數 ${ms.KfullSize} 個，其中自由自由度 ${ms.freeDofLabels.length} 個：[${ms.freeDofLabels.map(latexToReadableText).join(', ')}]，束制自由度 ${ms.restrainedDofLabels.length} 個。`
    )
  );

  children.push(
    makeH2('步驟 02：各桿件局部固端力推導、幾何轉換與桿端內力彙整'),
    makeBody(
      '先逐桿計算跨內載重固端彎矩與固端剪力，並換算為局部元素座標固端力向量 {f_FEM}（矩陣法局部座標彎矩以逆時針 CCW 為正，故 M^F = −FEM^CW）：'
    )
  );
  appendFemDerivationDetailsWord(children, ms.femDetails, mUnit, fUnit, {
    showShear: true,
    ccwLocalSign: true,
  });
  children.push(
    makeTable(
      ['桿件', '節點', 'L (m)', '傾角 α (°)', 'cosα', 'sinα', `Mi (${mUnit}, CCW+)`, `Mj (${mUnit}, CCW+)`],
      ms.memberSummaries.map((m) => [
        m.isAxial && !result.truss.applicable
          ? `${m.memberId} [軸力桿]`
          : m.isRigid
            ? `${m.memberId} [EI=∞]`
            : m.memberId,
        `${m.startNodeId}→${m.endNodeId}`,
        fmtNum(m.length, 2),
        fmtNum(m.angleDeg, 1),
        fmtNum(m.cos, 4),
        fmtNum(m.sin, 4),
        fmtNum(m.endForcesLocal[2], 3),
        fmtNum(m.endForcesLocal[5], 3),
      ]),
      { compact: true }
    )
  );

  children.push(makeH2('步驟 03：縮減剛度方程式 [K_ff]{D_f} = {P_f} 與位移解'));
  if (ms.freeDofLabels.length > 0 && ms.freeDofLabels.length <= 10) {
    children.push(
      makeMatrixTable(
        ms.freeDofLabels,
        ms.freeDofLabels,
        ms.Kff,
        `P_f (${fUnit}/${mUnit})`,
        ms.Pf,
        2
      )
    );
  } else if (ms.freeDofLabels.length > 10) {
    children.push(
      makeBody(
        `縮減勁度矩陣 [K_ff] 維度為 ${ms.freeDofLabels.length} × ${ms.freeDofLabels.length}（為保持版面簡潔，以下直接列出各自由度之等值外力 P_f 與精確位移解 D_f）。`
      )
    );
  }

  children.push(
    makeTable(
      ['自由度', `等值載重 P_f (${fUnit} / ${mUnit})`, '求得位移 D_f (m 或 rad)'],
      ms.freeDofLabels.map((lbl, i) => [
        latexToReadableText(lbl),
        fmtNum(ms.Pf[i] ?? 0, 3),
        (ms.Df[i] ?? 0).toExponential(5),
      ])
    )
  );
}

function appendStepImage(
  children: Array<Paragraph | Table>,
  img?: DiagramImageAsset
) {
  if (!img || img.data.length === 0) return;
  children.push(
    makeBody(img.title, { bold: true, color: '334155' }),
    makeImageParagraph(img, { before: 40, after: 120 })
  );
}

function appendForceMethodCore(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  fe: ForceEnergyDerivation,
  mode: 'consistent_deformation' | 'least_work' | 'unit_load' | 'castigliano',
  headingPrefix: string,
  stepImages?: Record<string, DiagramImageAsset>
) {
  const { mUnit } = getUnits(result);
  const titleMap = {
    consistent_deformation: '諧合變位法（Method of Consistent Deformation）',
    least_work: '最小功法（Theorem of Least Work）',
    unit_load: '單位力法（Unit Load Method）',
    castigliano: '卡氏第二定理（Castigliano’s Second Theorem）',
  };
  children.push(makeH1(`${headingPrefix}${titleMap[mode]}`, true));

  if (!fe.applicable) {
    children.push(makeWarning(fe.warning ?? '本結構不適用此力法／能量法。'));
    return;
  }

  const isDispQueryMode = mode === 'unit_load' || mode === 'castigliano';

  if (!isDispQueryMode) {
    children.push(
      makeH2('步驟 01：靜不定度判定與靜定基本結構選定'),
      makeBody(
        fe.isStaticallyDeterminate
          ? `本結構為靜定結構（靜不定度 r = 0），無須設定贅力即可直接由靜力平衡求得全部內力與彎矩函數。`
          : `靜不定度 r = ${fe.indeterminacy}。${fe.primaryStructureNote}`
      )
    );

    if (fe.axialRedundantNotes.length > 0) {
      for (const note of fe.axialRedundantNotes) {
        children.push(makeBody(`• 軸向贅力解耦說明：${note}`, { indent: 220 }));
      }
    }

    if (fe.redundants.length > 0) {
      children.push(
        makeTable(
          ['贅力符號', '說明', '單位', '求得贅力值'],
          fe.redundants.map((r) => [
            latexToReadableText(r.symbol),
            r.description,
            r.unit,
            fmtNum(r.solvedValue, 4),
          ])
        )
      );
    }

    children.push(makeH2('步驟 02：基本結構彎矩函數 M₀(x) 與單位贅力彎矩函數 mᵢ(x)'));
    appendStepImage(children, stepImages?.['fe_m0']);
    for (const r of fe.redundants) {
      appendStepImage(children, stepImages?.[`fe_unit_${r.index}`]);
    }
    const fnHeaders = [
      '桿件 (L, I/I₀)',
      'M₀(x)',
      ...fe.redundants.map((r) => `m_${r.index + 1}(x) [${latexToReadableText(r.symbol)}=1]`),
      '最終 M(x)',
    ];
    children.push(
      makeTable(
        fnHeaders,
        fe.memberFunctions.map((mf) => [
          `${mf.memberId} (${fmtNum(mf.length, 2)}m, ${
            mf.isAxial
              ? `軸力 ${fmtNum(mf.aRel ?? 1, 2)}A`
              : mf.isRigid
                ? 'EI=∞'
                : `${fmtNum(mf.iRel, 2)}I₀`
          })`,
          latexToReadableText(mf.m0Latex),
          ...mf.miLatex.map((ml) => latexToReadableText(ml)),
          latexToReadableText(mf.finalMLatex),
        ]),
        { compact: true }
      )
    );

    if (fe.redundants.length > 0) {
      children.push(
        makeH2(
          mode === 'consistent_deformation'
            ? '步驟 03：柔度係數 [δ] 與基本結構變位 {Δ₀}（皆乘以 EI₀）'
            : '步驟 03：最小功條件 ∂U/∂Xᵢ = ∫(M·mᵢ / EI)dx = 0 聯立矩陣（乘以 EI₀）'
        )
      );
      children.push(
        makeMatrixTable(
          fe.redundants.map((r) => `式 ${r.index + 1} (${r.symbol})`),
          fe.redundants.map((r) => r.symbol),
          fe.deltaMatrixEI,
          'Δᵢ₀ · EI₀',
          fe.delta0VectorEI,
          3
        )
      );

      // Detailed member integrals for Delta_i0
      for (let i = 0; i < fe.redundants.length; i++) {
        const details = fe.delta0Details[i] ?? [];
        if (details.length > 0) {
          children.push(
            makeBody(
              `Δ_${i + 1}0 · EI₀ = Σ ∫(M₀·m_${i + 1}/I_rel)dx = ${fmtNum(fe.delta0VectorEI[i] ?? 0, 4)}：`,
              { bold: true }
            )
          );
          children.push(
            makeTable(
              ['桿件', 'L (m)', 'I/I₀ 或 A/A₀', 'M₀(x) / N₀', `m_${i + 1}(x) / n_${i + 1}`, '積分值 (×EI₀)'],
              details.map((d) => [
                d.memberId,
                fmtNum(d.length, 2),
                d.isAxial
                  ? `軸力 (${fmtNum(d.aRel ?? 1, 2)}A)`
                  : d.isRigid
                    ? '∞ (剛性)'
                    : fmtNum(d.iRel, 2),
                latexToReadableText(d.mAPolyLatex),
                latexToReadableText(d.mBPolyLatex),
                d.isRigid ? '0 (EI=∞)' : fmtNum(d.integralEI, 4),
              ]),
              { compact: true }
            )
          );
        }
      }

      children.push(
        makeH2(
          mode === 'consistent_deformation'
            ? '步驟 04：諧合方程式 [δ]{X} + {Δ₀} = {0} 解得贅力'
            : '步驟 04：最小功法解得贅力與總應變能 U'
        )
      );
      for (const r of fe.redundants) {
        children.push(
          makeFormula(`${r.symbol} = ${fmtNum(r.solvedValue, 4)}\\text{ ${r.unit}}`, r.description)
        );
      }
    }

    if (mode === 'least_work') {
      children.push(
        makeFormula(
          `U \\cdot EI_0 = \\sum \\int_0^L \\frac{M(x)^2}{2\\,I_{rel}}\\,dx = ${fmtNum(fe.strainEnergyEI, 4)}\\text{ ; } U = ${fe.strainEnergyActual.toExponential(4)}`,
          '總彎曲應變能 U'
        )
      );
    }

    children.push(makeH2('步驟 05：疊加最終桿端彎矩（順時鐘為正）'));
    children.push(
      makeTable(
        ['桿件', '節點 i→j', `M_ij (${mUnit}, ↻+)`, `M_ji (${mUnit}, ↻+)`],
        result.members.map((m) => {
          const em = fe.endMoments[m.memberId];
          return [
            m.memberId,
            `${m.startNodeId}→${m.endNodeId}`,
            fmtNum(em?.mij ?? -m.endForcesLocal[2], 3),
            fmtNum(em?.mji ?? -m.endForcesLocal[5], 3),
          ];
        })
      )
    );
  } else {
    // Unit load or Castigliano displacement query
    const q = fe.query;
    children.push(
      makeH2(
        mode === 'unit_load'
          ? '步驟 01：查詢變位標的與單位虛力系統設定'
          : '步驟 01：查詢變位與虛擬廣義力 Q（偏微分 ∂M/∂Q）'
      ),
      makeBody(
        mode === 'unit_load'
          ? `欲求節點 ${q.nodeId} 之「${q.dofLabel}」，於靜定基本結構上施加「${q.unitLoadLabel}」求得單位虛力彎矩函數 m̄(x)，再與真實結構之最終彎矩函數 M(x) 進行虛功積分。`
          : `欲求節點 ${q.nodeId} 之「${q.dofLabel}」，於基本結構對應自由度施加虛擬外力 Q，由卡氏第二定理 Δ = ∂U/∂Q = Σ ∫[M(x)·(∂M/∂Q)/(EI)]dx，其中 ∂M/∂Q 即等於單位虛力彎矩 m̄(x)。`
      )
    );

    if (mode === 'castigliano') {
      children.push(
        makeFormula(
          `U = \\sum \\int_0^L \\frac{M(x)^2}{2EI}\\,dx = ${fe.strainEnergyActual.toExponential(4)}\\text{（}U\\cdot EI_0 = ${fmtNum(fe.strainEnergyEI, 4)}\\text{）}`,
          '總彎曲應變能'
        )
      );
    }

    children.push(
      makeH2(
        mode === 'unit_load'
          ? '步驟 02：實彎矩 M(x) 與單位虛力彎矩 m̄(x) 逐桿積分表'
          : '步驟 02：M(x) 與 ∂M/∂Q 逐桿卡氏積分明細表'
      )
    );
    appendStepImage(children, stepImages?.['fe_final']);
    appendStepImage(children, stepImages?.['fe_query']);
    children.push(
      makeTable(
        [
          '桿件',
          'L (m)',
          'I/I₀ 或 A/A₀',
          '實內力 M(x) / N',
          mode === 'unit_load' ? '虛力 m̄(x) / n' : '偏導數 ∂/∂Q',
          '積分值 (×EI₀)',
        ],
        q.memberDetails.map((d) => [
          d.memberId,
          fmtNum(d.length, 2),
          d.isAxial
            ? `軸力 (${fmtNum(d.aRel ?? 1, 2)}A)`
            : d.isRigid
              ? '∞ (剛性)'
              : fmtNum(d.iRel, 2),
          latexToReadableText(d.mAPolyLatex),
          latexToReadableText(d.mBPolyLatex),
          d.isRigid ? '0 (EI=∞)' : fmtNum(d.integralEI, 4),
        ]),
        { compact: true }
      )
    );

    const diff = Math.abs(q.valueActual - q.dsmCheckActual);
    children.push(
      makeH2('步驟 03：變位計算結果與直接勁度法（DSM）核對'),
      makeFormula(
        `\\Delta \\cdot EI_0 = ${fmtNum(q.valueEI, 4)}\\text{ ; } \\Delta = ${q.valueActual.toExponential(5)}\\text{ ${q.resultUnit}}`,
        `${q.nodeId} 點 ${q.dofLabel}`
      ),
      makeTable(
        ['項目', '數值'],
        [
          ['目標節點與自由度', `節點 ${q.nodeId} — ${q.dofLabel}`],
          [mode === 'unit_load' ? '單位力法求得變位' : '卡氏第二定理求得變位', `${q.valueActual.toExponential(5)} ${q.resultUnit}`],
          ['直接勁度法 (DSM) 基準值', `${q.dsmCheckActual.toExponential(5)} ${q.resultUnit}`],
          ['兩法絕對誤差', `${diff.toExponential(3)} ${q.resultUnit}`],
        ]
      )
    );
  }
}

function appendTrussMethodSection(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  method: 'truss_joints' | 'truss_sections' | 'truss_loop' | 'truss_castigliano',
  headingPrefix: string,
  stepImages?: Record<string, DiagramImageAsset>,
  castiglianoConfig?: TrussCastiglianoConfig
) {
  const truss = result.truss;
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const titleMap = {
    truss_joints: '節點法（Method of Joints）',
    truss_sections: '剖面法（Method of Sections）',
    truss_loop: '迴路法（Loop / Circuit Method）',
    truss_castigliano: '廣義卡氏第二定理（Generalized Castigliano’s Second Theorem）',
  };
  children.push(makeH1(`${headingPrefix}${titleMap[method]}`));

  // Beam / Frame / Composite Generalized Castigliano pipeline when model is not a pure truss
  if (method === 'truss_castigliano' && !truss?.applicable) {
    const cfg = castiglianoConfig ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG;
    const gc = solveFrameGeneralizedCastigliano(result, cfg.effects);
    const fe = result.forceEnergy;
    if (!gc.applicable) {
      children.push(makeWarning(gc.reason ?? '廣義卡氏第二定理無法求解目前梁／剛架設定。'));
      return;
    }

    const fmtDisp = (val: number) => {
      const c = cleanZero(val, 1e-11);
      if (c === 0) return '0';
      if (Math.abs(c) < 1e-3 || Math.abs(c) >= 1e5) return c.toExponential(3);
      return fmtNum(c, 5);
    };

    children.push(
      makeH2('步驟 01：廣義卡氏第二定理原理與靜定基本結構設定'),
      makeFormula(
        'Σ ∫ [M(x)/EI] m_i(x) dx + Σ ∫ (α·ΔT_g/h) m_i(x) dx + Σ ∫ (N/EA + α·ΔT_m) n_i(x) dx + Σ n̄_i·e₀ = Δ_sup,i'
      ),
      makeFormula('[δ]{X} = {Δ_sup} - {Δ_0} - {Δ_T,彎曲} - {Δ_T,軸向} - {Δ_e}'),
      makeBody(fe.primaryStructureNote)
    );
    for (const red of gc.redundants) {
      children.push(
        makeBody(`  • ${red.symbol} = ${latexToReadableText(red.label)}：${red.description}`, {
          indent: 180,
        })
      );
    }

    children.push(makeH2('步驟 02：基本靜定結構 M₀(x) 與單位贅力 m_i(x) 解析圖'));
    appendStepImage(children, stepImages?.['fe_m0']);
    for (const red of gc.redundants) {
      appendStepImage(children, stepImages?.[`fe_unit_${red.index}`]);
    }

    children.push(
      makeH2('步驟 03：廣義柔度矩陣、各項變位向量與贅力求解'),
      makeBody(
        `參考彎曲勁度 EI₀ = ${fmtNum(result.model.baseEI, 1)} ${mUnit}·m，熱膨脹係數 α = ${cfg.effects.alpha} /°C`
      ),
      makeTable(
        [
          '贅力',
          '外載重 Δ₀',
          '彎曲溫差 Δ_T,彎',
          '軸向溫升 Δ_T,軸',
          '製作誤差 Δ_e',
          '支承變位 Δ_sup',
          '右端項 RHS',
          '求解值 X',
        ],
        gc.redundants.map((red, i) => [
          `${red.symbol} (${latexToReadableText(red.label)})`,
          fmtDisp(gc.deltaLoad[i]),
          fmtDisp(gc.deltaTempBend[i]),
          fmtDisp(gc.deltaTempAxial[i]),
          fmtDisp(gc.deltaError[i]),
          fmtDisp(gc.deltaSupport[i]),
          fmtDisp(gc.rhs[i]),
          `${fmtNum(red.generalizedValue, 3)} ${red.unit}`,
        ]),
        { compact: true }
      )
    );

    children.push(makeH2('步驟 04：疊加最終內力、廣義彎矩圖（BMD）與桿端彎矩總表'));
    appendStepImage(children, stepImages?.['fe_gc_final']);
    children.push(
      makeTable(
        ['桿件', '最終彎矩／軸力式', `M_ij (${mUnit})`, `M_ji (${mUnit})`, `極值 |M|max (${mUnit})`],
        gc.memberRows.map((row) => [
          row.memberId,
          latexToReadableText(row.finalMLatex),
          row.isAxial ? '—' : fmtNum(row.mij, 3),
          row.isAxial ? '—' : fmtNum(row.mji, 3),
          row.isAxial ? `N=${fmtNum(row.axialForce, 3)} ${fUnit}` : fmtNum(row.maxAbsM, 3),
        ]),
        { compact: true }
      )
    );

    children.push(
      makeH2('步驟 05：最終支承反力總表與靜力平衡檢核'),
      makeTable(
        ['支承節點', `Rx (${fUnit})`, `Ry (${fUnit})`, `Mz (${mUnit}, CCW+)`],
        gc.finalReactions.map((rRow) => [
          rRow.hasSpring ? `${rRow.nodeId} (彈性支承)` : rRow.nodeId,
          fmtNum(rRow.rx, 3),
          fmtNum(rRow.ry, 3),
          fmtNum(rRow.mz, 3),
        ]),
        { compact: true }
      ),
      makeBody(
        `整體靜力平衡檢核：ΣFx = ${fmtNum(gc.equilibriumResidual.sumFx, 4)} ${fUnit}，ΣFy = ${fmtNum(gc.equilibriumResidual.sumFy, 4)} ${fUnit}，ΣMz = ${fmtNum(gc.equilibriumResidual.sumMz, 4)} ${mUnit}`
      )
    );
    return;
  }

  if (!truss?.applicable) {
    children.push(makeBody(truss?.reason ?? '本模型非純平面桁架，無法套用桁架專法。'));
    return;
  }

  // Dedicated 4-step pipeline for Generalized Castigliano (matches TrussCastiglianoSection.tsx exactly!)
  if (method === 'truss_castigliano') {
    const cfg = castiglianoConfig ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG;
    const gc = solveTrussGeneralizedCastigliano(
      result.model,
      result.nodes,
      result.members,
      cfg.preference,
      cfg.customIds,
      cfg.effects
    );

    if (!gc.applicable) {
      children.push(makeWarning(gc.reason ?? '廣義卡氏第二定理無法求解目前贅力設定。'));
      return;
    }

    if (gc.indeterminacy > 3) {
      children.push(
        makeWarning(
          `本桁架為 ${gc.indeterminacy} 度靜不定（超過 3 度靜不定考試手算上限），已省略詳細逐桿展開與柔度矩陣計算步驟，以下直接呈現最終支承反力與桿件軸力總表。`
        )
      );
    } else {
      const prefLabel =
        cfg.preference === 'external_first'
          ? '外幾何贅力優先（支承反力）'
          : cfg.preference === 'internal_first'
            ? '內幾何贅力優先（桿件軸力）'
            : '自訂幾何贅力';

      // Step 01: Indeterminacy & Redundant Selection (NO premature reaction equilibrium!)
      children.push(
        makeH2(`步驟 01：靜不定度判別與幾何贅力選取（s = ${gc.indeterminacy}）`),
        makeFormula(
          `s = m + r - 2j = ${result.members.length} + ${truss.reactionCount} - 2(${result.nodes.length}) = ${gc.indeterminacy}`,
          '靜不定度'
        ),
        makeBody(
          `註：本桁架為 ${gc.indeterminacy} 度靜不定結構，在未知幾何贅力尚未求出前，無法僅憑整體靜力平衡求得全部支承反力或桿件內力；須先解除 ${gc.indeterminacy} 個獨立幾何贅力形成靜定基本桁架。`
        ),
        makeBody(`贅力選取策略：${prefLabel}（共 ${gc.redundants.length} 個獨立幾何贅力）：`, {
          bold: true,
        }),
        ...gc.redundants.map((r) =>
          makeBody(`  • ${r.symbol}：${r.candidate.label}`, { indent: 180 })
        )
      );
      appendStepImage(children, stepImages?.['truss_gc_primary']);

      // Step 02: Primary N0, Unit Forces n_{e,k}, Non-load Deformations & Step Diagrams
      children.push(
        makeH2('步驟 02：基本靜定桁架軸力 N₀、單位贅力內力 nₑ,ₖ 與非外力變形明細'),
        makeBody(
          `依線性疊加原理 N_e = N_{e,0} + Σ n_{e,k}·X_k，故 ∂N_e/∂X_k = n_{e,k}；各桿總軸向變形量 ΔL_e = N_e L_e / (E_e A_e) + αΔT_e L_e + e_{0,e}。`
        )
      );
      appendStepImage(children, stepImages?.['truss_gc_n0']);
      gc.redundants.forEach((_, idx) => {
        appendStepImage(children, stepImages?.[`truss_gc_unit_${idx}`]);
      });
      children.push(
        makeTable(
          [
            '桿件',
            'L (m)',
            `N₀ (${fUnit})`,
            ...gc.redundants.map((r) => `n(${r.symbol})`),
            'αΔTL (mm)',
            'e₀ (mm)',
          ],
          gc.memberRows.map((row) => [
            row.memberId,
            fmtNum(row.length, 2),
            fmtNum(row.n0, 2),
            ...row.unitForces.map((u) => fmtNum(u, 3)),
            fmtNum(row.tempStrainLen * 1000, 3),
            fmtNum(row.errorLen * 1000, 3),
          ]),
          { compact: true }
        )
      );

      // Step 03: Generalized Castigliano Compatibility Equations & Solving Redundants X
      children.push(
        makeH2('步驟 03：廣義卡氏第二定理諧合方程與贅力求解'),
        makeFormula(
          '\\frac{\\partial U^*}{\\partial X_i} = \\sum_{e=1}^{m}\\left(\\frac{N_e L_e}{E_e A_e} + \\alpha \\Delta T_e L_e + e_{0,e}\\right) n_{e,i} = \\sum_{p}\\left(r_{px,i}\\Delta_{px} + r_{py,i}\\Delta_{py}\\right)',
          '廣義卡二定理'
        ),
        makeFormula(
          '\\sum_{j=1}^{s} f_{ij} X_j = \\delta_i^{\\text{sup}} - \\delta_{i0}^{\\text{load}} - \\delta_{i0}^{\\text{temp}} - \\delta_{i0}^{\\text{err}}',
          '諧合矩陣方程'
        ),
        makeTable(
          [
            '贅力',
            '外力項 δ_load (mm)',
            '溫差項 δ_temp (mm)',
            '誤差項 δ_err (mm)',
            '支承變位 δ_sup (mm)',
            '右式淨位移 RHS (mm)',
          ],
          gc.redundants.map((r, i) => [
            r.symbol,
            fmtNum(gc.deltaLoad[i] * 1000, 4),
            fmtNum(gc.deltaTemp[i] * 1000, 4),
            fmtNum(gc.deltaError[i] * 1000, 4),
            fmtNum(gc.deltaSupport[i] * 1000, 4),
            fmtNum(gc.rhs[i] * 1000, 4),
          ]),
          { compact: true }
        ),
        makeBody('逐桿代入展開計算式（供逐項訂正核對）：', { bold: true })
      );

      gc.redundants.forEach((ri, i) => {
        children.push(makeBody(`• 第 ${i + 1} 個贅力 ${ri.symbol}（${ri.candidate.label}）：`, { bold: true }));
        const fiiTerms = gc.memberRows
          .filter((row) => Math.abs(row.unitForces[i]) > 1e-5)
          .map(
            (row) =>
              `\\frac{(${fmtNum(row.unitForces[i], 3)})^2(${fmtNum(row.length, 2)})}{${fmtNum(row.EA, 0)}}`
          );
        const loadTerms = gc.memberRows
          .filter((row) => Math.abs(row.n0 * row.unitForces[i]) > 1e-5)
          .map(
            (row) =>
              `\\frac{(${fmtNum(row.n0, 2)})(${fmtNum(row.unitForces[i], 3)})(${fmtNum(row.length, 2)})}{${fmtNum(row.EA, 0)}}`
          );
        const tempTerms = gc.memberRows
          .filter((row) => Math.abs(row.tempStrainLen * row.unitForces[i]) > 1e-9)
          .map(
            (row) =>
              `(${fmtNum(row.tempStrainLen * 1000, 3)})(${fmtNum(row.unitForces[i], 3)})`
          );
        const errTerms = gc.memberRows
          .filter((row) => Math.abs(row.errorLen * row.unitForces[i]) > 1e-9)
          .map(
            (row) =>
              `(${fmtNum(row.errorLen * 1000, 3)})(${fmtNum(row.unitForces[i], 3)})`
          );
        if (fiiTerms.length > 0) {
          children.push(
            makeFormula(
              `f_{${i + 1}${i + 1}} = ${fiiTerms.join(' + ')} = ${fmtNum(gc.flexMatrix[i][i], 7)}\\;\\text{m/${fUnit}}`,
              `f_${i + 1}${i + 1}`
            )
          );
        }
        if (loadTerms.length > 0) {
          children.push(
            makeFormula(
              `\\delta_{${i + 1},0}^{\\text{load}} = ${loadTerms.join(' + ')} = ${fmtNum(gc.deltaLoad[i] * 1000, 4)}\\;\\text{mm}`,
              `δ_${i + 1},0(load)`
            )
          );
        }
        if (tempTerms.length > 0) {
          children.push(
            makeFormula(
              `\\delta_{${i + 1},0}^{\\text{temp}} = ${tempTerms.join(' + ')} = ${fmtNum(gc.deltaTemp[i] * 1000, 4)}\\;\\text{mm}`,
              `δ_${i + 1},0(temp)`
            )
          );
        }
        if (errTerms.length > 0) {
          children.push(
            makeFormula(
              `\\delta_{${i + 1},0}^{\\text{err}} = ${errTerms.join(' + ')} = ${fmtNum(gc.deltaError[i] * 1000, 4)}\\;\\text{mm}`,
              `δ_${i + 1},0(err)`
            )
          );
        }
      });

      children.push(
        makeBody('柔度矩陣聯立方程 [f]{X} = {RHS}（單位：m/力 與 m）：', { bold: true }),
        makeMatrixTable(
          gc.redundants.map((r) => `式 ${r.index + 1} (${r.symbol})`),
          gc.redundants.map((r) => r.symbol),
          gc.flexMatrix,
          'RHS (m)',
          gc.rhs,
          6
        )
      );
      gc.redundants.forEach((r) => {
        children.push(
          makeFormula(`${r.symbol} = ${fmtNum(r.solvedValue, 3)}\\;\\text{${fUnit}}`, `解得 ${r.symbol}`)
        );
      });
    }

    // Step 04 (or Step 01 when >3): Final Reactions, Equilibrium Check & Member Axial Forces
    children.push(
      makeH2(
        gc.indeterminacy <= 3
          ? '步驟 04：最終支承反力、桿件軸力疊加與靜力平衡檢核'
          : '最終支承反力、桿件軸力與靜力平衡檢核'
      ),
      makeBody(
        `整體靜力平衡檢核：ΣFx = ${fmtNum(gc.equilibriumResidual.sumFx, 5)}、ΣFy = ${fmtNum(gc.equilibriumResidual.sumFy, 5)}、ΣMz = ${fmtNum(gc.equilibriumResidual.sumMz, 5)}。`
      ),
      makeBody('最終支承反力表（向右 +X、向上 +Y）：', { bold: true }),
      makeTable(
        ['支承節點', `Rx (${fUnit})`, `Ry (${fUnit})`],
        gc.finalReactions.map((fr) => [fr.nodeId, fmtNum(fr.rx, 3), fmtNum(fr.ry, 3)]),
        { compact: true }
      ),
      makeBody('最終桿件軸力與總變形量總表（拉力 + / 壓力 -）：', { bold: true }),
      makeTable(
        gc.indeterminacy <= 3
          ? ['桿件', `N₀ (${fUnit})`, '疊加計算式 N₀ + Σn·X', `最終軸力 N (${fUnit}, 拉+)`, '性質', '總變形量 ΔL (mm)']
          : ['桿件', '端點', '長度 L (m)', `最終軸力 N (${fUnit}, 拉+)`, '性質', '總變形量 ΔL (mm)'],
        gc.memberRows.map((row) => {
          const stateLabel =
            row.state === 'T' ? '拉力 (T)' : row.state === 'C' ? '壓力 (C)' : '零力 (0)';
          if (gc.indeterminacy <= 3) {
            const terms = [fmtNum(row.n0, 2)];
            row.unitForces.forEach((u, idx) => {
              if (Math.abs(u) > 1e-4) {
                terms.push(`(${fmtNum(u, 3)})(${fmtNum(gc.solvedX[idx], 2)})`);
              }
            });
            return [
              row.memberId,
              fmtNum(row.n0, 3),
              terms.join(' + '),
              fmtNum(row.finalForce, 3),
              stateLabel,
              fmtNum(row.totalElongation * 1000, 4),
            ];
          }
          return [
            row.memberId,
            `${row.startNodeId}→${row.endNodeId}`,
            fmtNum(row.length, 3),
            fmtNum(row.finalForce, 3),
            stateLabel,
            fmtNum(row.totalElongation * 1000, 4),
          ];
        }),
        { compact: true }
      )
    );
    return;
  }

  // Non-Castigliano truss methods (truss_joints, truss_sections, truss_loop)
  children.push(
    makeBody(
      `靜定度檢核：m + r - 2j = ${truss.memberCount} + ${truss.reactionCount} - 2(${truss.nodeCount}) = ${truss.indeterminacy}（${truss.indeterminacy === 0 ? '靜定桁架' : `${truss.indeterminacy} 次靜不定桁架`}）。`
    )
  );

  if (truss.reactionCount <= 3 && truss.reactionEqsLatex && truss.reactionEqsLatex.length > 0) {
    children.push(makeH2('步驟 01：整體靜力平衡求支承反力'));
    for (const eq of truss.reactionEqsLatex) {
      children.push(makeFormula(eq, '整體平衡'));
    }
  } else if (truss.reactionCount > 3) {
    children.push(
      makeBody(
        `註：本桁架具 r = ${truss.reactionCount} 個支承反力（外靜不定），須先透過靜不定迴路柔度法求解冗力後，方可求得全部支承反力。`
      )
    );
  }

  if (truss.zeroForceMembers.length > 0) {
    children.push(
      makeBody(
        `自動辨識零力桿：${truss.zeroForceMembers.map((z) => z.memberId).join('、')}（共 ${truss.zeroForceMembers.length} 支）。`
      )
    );
  }

  if (method === 'truss_joints') {
    if (!truss.joints.applicable) {
      children.push(makeBody(truss.joints.reason ?? '節點法無法獨立求解此靜不定桁架。'));
    } else {
      children.push(makeH2('步驟 02：逐點平衡詳細計算式與自由體圖'));
      for (const st of truss.joints.steps) {
        const dirTxt = st.bars
          .map(
            (b) =>
              `${b.memberId}(${fmtNum(b.ux, 3)}, ${fmtNum(b.uy, 3)}${b.known ? `, 已知=${fmtNum(b.force, 2)}` : ', 未知'})`
          )
          .join('；');
        children.push(makeBody(`(${st.step}) 節點 ${st.nodeId} — 方向餘弦：${dirTxt}`, { bold: true }));
        appendStepImage(children, stepImages?.[`truss_joint_${st.step}`]);
        children.push(makeFormula(st.expandedFxLatex ?? st.eqFxLatex, 'ΣFx = 0'));
        children.push(makeFormula(st.expandedFyLatex ?? st.eqFyLatex, 'ΣFy = 0'));
        if (st.solveStepsLatex && st.solveStepsLatex.length > 0) {
          for (const sl of st.solveStepsLatex) {
            children.push(makeFormula(sl, '求解'));
          }
        }
        const solvedTxt = st.solved
          .map((s) => `N_${s.memberId} = ${fmtNum(s.force, 2)} ${fUnit} (${s.state})`)
          .join('；');
        children.push(makeBody(`  ⇒ 求得：${solvedTxt}`));
      }
    }
  } else if (method === 'truss_sections') {
    if (!truss.sections.applicable) {
      children.push(makeBody(truss.sections.reason ?? '剖面法無法獨立求解此桁架。'));
    } else {
      children.push(makeH2('步驟 02：各剖面自由體解析圖與詳細計算式'));
      for (const cut of truss.sections.cuts) {
        const fbdLabel =
          cut.fbdNodeIds.length === 1
            ? `局部自由體（節點 ${cut.fbdNodeIds[0]}）`
            : cut.fbdSide === 'left'
              ? '左側自由體'
              : '右側自由體';
        children.push(
          makeBody(
            `${cut.label}（取${fbdLabel}，切斷桿件：${cut.cutMemberIds.join('、')}）`,
            { bold: true }
          )
        );
        appendStepImage(children, stepImages?.[`truss_section_${cut.cutIndex}`]);
        for (const eq of cut.equations) {
          children.push(makeBody(`  • 目標桿件 ${eq.targetMemberId}：${eq.description}`));
          children.push(
            makeFormula(eq.expandedEqLatex ?? eq.eqLatex, `N_${eq.targetMemberId}`)
          );
        }
      }
    }
  } else {
    const indet = truss.loop.indeterminate;
    if (indet && truss.indeterminacy > 3) {
      children.push(
        makeWarning(
          `本桁架為 ${truss.indeterminacy} 度靜不定（超過 3 度靜不定考試手算上限），已省略詳細迴路柔度方程與逐桿疊加步驟，僅於下方呈現最終桿件軸力與伸長量總表。`
        )
      );
    } else if (indet) {
      children.push(
        makeH2(
          `${truss.reactionCount <= 3 ? '步驟 02' : '步驟 01'}：靜不定桁架迴路柔度法（${indet.redundants.length} 個獨立迴路冗力）`
        )
      );
      appendStepImage(children, stepImages?.['truss_sub_n0']);
      indet.redundants.forEach((r, idx) => {
        appendStepImage(children, stepImages?.[`truss_sub_unit_${idx}`]);
        children.push(
          makeFormula(`${r.symbol} = ${fmtNum(r.solvedValue, 3)}\\;\\text{${fUnit}}`, r.description)
        );
      });
      children.push(
        makeTable(
          ['桿件', `N₀ (${fUnit})`, '疊加計算式 N₀ + Σn·X', `最終 N (${fUnit}, 拉+)`],
          truss.memberSummary.map((ms) => {
            const n0 = indet.primaryForces[ms.memberId] ?? 0;
            const terms = [fmtNum(n0, 2)];
            indet.redundants.forEach((r, idx) => {
              const u = r.unitForces[ms.memberId] ?? 0;
              if (Math.abs(u) > 1e-4) {
                terms.push(`(${fmtNum(u, 3)})(${fmtNum(indet.solvedX[idx], 2)})`);
              }
            });
            return [
              ms.memberId,
              fmtNum(n0, 2),
              terms.join(' + '),
              fmtNum(indet.finalForces[ms.memberId] ?? ms.force, 3),
            ];
          }),
          { compact: true }
        )
      );
    }
    if (truss.indeterminacy <= 3) {
      children.push(makeH2(`獨立基本封閉迴路（共 c = ${truss.loop.cycleCount} 個）`));
      for (const lp of truss.loop.fundamentalLoops) {
        children.push(
          makeBody(
            `  • ${lp.label}：桿件 ${lp.memberIds.join('、')}，位移閉合殘差 (${fmtNum(lp.closureResidualX, 6)}, ${fmtNum(lp.closureResidualY, 6)}) m`
          )
        );
      }
    }
  }

  children.push(makeH2('全桁架桿件軸力與伸長量總表（拉力 + / 壓力 -）'));
  children.push(
    makeTable(
      ['桿件', '端點', '長度 L (m)', `軸力 N (${fUnit}, 拉+)`, '性質', '伸長量 ΔL (mm)'],
      truss.memberSummary.map((ms) => [
        ms.memberId,
        `${ms.startNodeId}→${ms.endNodeId}`,
        fmtNum(ms.length, 3),
        fmtNum(ms.force, 3),
        ms.state === 'T' ? '拉力 (T)' : ms.state === 'C' ? '壓力 (C)' : '零力 (0)',
        fmtNum(ms.elongation * 1000, 4),
      ]),
      { compact: true }
    )
  );
}

function appendOverLimitSummarySection(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  title: string,
  reason: string
) {
  const { fUnit, mUnit } = getUnits(result);
  children.push(makeH1(title, true), makeWarning(reason));
  children.push(
    makeTable(
      ['桿件', '節點', `軸力 N (${fUnit}, 拉+)`, `剪力 Vi (${fUnit})`, `桿端彎矩 Mij (${mUnit}, CW+)`, `桿端彎矩 Mji (${mUnit}, CW+)`],
      result.members.map((m) => [
        m.memberId,
        `${m.startNodeId}→${m.endNodeId}`,
        fmtNum(cleanZero(-m.endForcesLocal[0], 1e-6), 3),
        fmtNum(m.endForcesLocal[1], 3),
        fmtNum(-m.endForcesLocal[2], 3),
        fmtNum(-m.endForcesLocal[5], 3),
      ]),
      { compact: true }
    )
  );
}

function appendMethodToDoc(
  children: Array<Paragraph | Table>,
  result: FrameAnalysisResult,
  method: FrameSolutionMethod,
  headingPrefix: string,
  stepImages?: Record<string, DiagramImageAsset>,
  castiglianoConfig?: TrussCastiglianoConfig
) {
  const dispDofCount = result.directStiffness.applicable
    ? result.directStiffness.dofs.length
    : result.staticCheck.kinematicIndeterminacyInext;
  const fullDofCount = result.staticCheck.freeDofCount;
  const forceIndetCount = result.forceEnergy.applicable
    ? result.forceEnergy.indeterminacy
    : result.staticCheck.staticIndeterminacy;
  const methodMeta = FRAME_EXPORT_METHODS.find((m) => m.id === method);
  const methodTitle = `${headingPrefix}${methodMeta?.label ?? method}`;

  if (method === 'moment_distribution') {
    const md = result.momentDistribution;
    const mdUnknownCount = md.applicable
      ? md.seedVars.length + md.swayParams.length
      : dispDofCount;
    if (mdUnknownCount > 3) {
      const parts: string[] = [];
      if (md.applicable) {
        if (md.seedVars.length > 0) parts.push(`出發點未知數 ${md.seedVars.length} 個`);
        if (md.swayParams.length > 0) parts.push(`側移未知數 ${md.swayParams.length} 個`);
      }
      const detail = parts.length > 0 ? `（${parts.join('、')}）` : '';
      appendOverLimitSummarySection(
        children,
        result,
        methodTitle,
        `本結構綜合彎矩分配法共需 ${mdUnknownCount} 個未知數${detail}（超過 3 個未知數上限），已省略詳細計算步驟，僅列出最終內力結果。`
      );
      return;
    }
  }

  if (
    (method === 'slope_deflection' || method === 'direct_stiffness') &&
    dispDofCount > 3
  ) {
    appendOverLimitSummarySection(
      children,
      result,
      methodTitle,
      `本結構含 ${dispDofCount} 個獨立位移自由度（超過 3 個自由度考試手算上限），已省略詳細計算步驟，僅列出最終內力結果。`
    );
    return;
  }

  if (method === 'matrix_stiffness' && fullDofCount > 3) {
    appendOverLimitSummarySection(
      children,
      result,
      methodTitle,
      `本結構含 ${fullDofCount} 個自由位移自由度（超過 3 個自由度考試手算上限），已省略詳細矩陣組裝與求解步驟，僅列出最終內力結果。`
    );
    return;
  }

  if (
    (method === 'consistent_deformation' ||
      method === 'least_work' ||
      method === 'unit_load' ||
      method === 'castigliano') &&
    forceIndetCount > 3
  ) {
    appendOverLimitSummarySection(
      children,
      result,
      methodTitle,
      `本結構為 ${forceIndetCount} 度靜不定（超過 3 度靜不定考試手算上限），已省略詳細柔度積分與聯立求解步驟，僅列出最終內力結果。`
    );
    return;
  }

  switch (method) {
    case 'slope_deflection':
      appendSlopeDeflectionSection(children, result, result.slopeDeflection, headingPrefix);
      break;
    case 'moment_distribution':
      appendMomentDistributionSection(children, result, result.momentDistribution, headingPrefix);
      break;
    case 'direct_stiffness':
      appendDirectStiffnessSection(children, result, result.directStiffness, headingPrefix);
      break;
    case 'matrix_stiffness':
      appendMatrixStiffnessSection(children, result, result.matrixDerivation, headingPrefix);
      break;
    case 'consistent_deformation':
    case 'least_work':
    case 'unit_load':
    case 'castigliano':
      appendForceMethodCore(children, result, result.forceEnergy, method, headingPrefix, stepImages);
      break;
    case 'truss_joints':
    case 'truss_sections':
    case 'truss_loop':
    case 'truss_castigliano':
      appendTrussMethodSection(
        children,
        result,
        method,
        headingPrefix,
        stepImages,
        castiglianoConfig
      );
      break;
  }
}

function appendHalfStructureNote(
  children: Array<Paragraph | Table>,
  half: SymmetryHalfSolution,
  selectedMethods: FrameSolutionMethod[]
) {
  children.push(
    makeH2(`${half.title}（位移法 ${half.dispDofCount} DOF / 力法 r=${half.forceIndeterminacy}）`),
    makeBody(`對稱軸邊界條件：${half.axisBoundaryNote}`)
  );
  // If user selected force/energy methods and half structure is feasible, include its concise derivation
  const wantForce = selectedMethods.some((m) =>
    ['consistent_deformation', 'least_work', 'unit_load', 'castigliano'].includes(m)
  );
  const wantDisp = selectedMethods.some((m) =>
    ['slope_deflection', 'moment_distribution', 'direct_stiffness'].includes(m)
  );

  if (wantDisp && half.analysis.directStiffness.applicable) {
    const ds = half.analysis.directStiffness;
    children.push(
      makeBody(
        `半結構位移自由度（共 ${ds.dofs.length} 個）：${ds.dofs.map((d) => `${latexToReadableText(d.symbol)} = ${fmtNum(ds.DEI[d.index] ?? 0, 3)} / EI₀`).join('；')}`,
        { indent: 220 }
      )
    );
  }
  if (wantForce && half.analysis.forceEnergy.applicable) {
    const fe = half.analysis.forceEnergy;
    children.push(
      makeBody(
        fe.redundants.length === 0
          ? '半結構於力法為靜定（r = 0），直接靜力平衡求解。'
          : `半結構贅力解（r = ${fe.indeterminacy}）：${fe.redundants.map((r) => `${latexToReadableText(r.symbol)} = ${fmtNum(r.solvedValue, 3)} ${r.unit}`).join('；')}`,
        { indent: 220 }
      )
    );
  }
}

function computeWordFileName(options: FrameWordExportOptions): string {
  const rawTitle = (options.documentTitle || options.result.model.title || '平面剛架').trim();
  const safeTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '_');
  const methodSuffix =
    options.selectedMethods.length === 1
      ? `_${FRAME_EXPORT_METHODS.find((m) => m.id === options.selectedMethods[0])?.label ?? ''}`
      : options.selectedMethods.length === FRAME_EXPORT_METHODS.length
        ? `_全${FRAME_EXPORT_METHODS.length}法詳解`
        : options.selectedMethods.length > 1
          ? `_${options.selectedMethods.length}種解法`
          : '_分析總表';
  return `${safeTitle}${methodSuffix}.docx`;
}

function buildFrameWordChildren(options: FrameWordExportOptions): {
  children: Array<Paragraph | Table>;
  titleName: string;
  selectedLabels: string;
} {
  const {
    result,
    selectedMethods,
    includeSummary,
    includeSymmetry,
    diagramImages = [],
    influenceLineItems = [],
    stepImages,
    castiglianoConfig,
    documentTitle,
  } = options;
  const { model, staticCheck } = result;
  const { fUnit, mUnit } = getUnits(result);
  const titleName = (documentTitle || model.title || '平面結構學解答').trim();
  const today = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const selectedLabels = selectedMethods
    .map((id) => FRAME_EXPORT_METHODS.find((m) => m.id === id)?.label ?? id)
    .join('、');

  const children: Array<Paragraph | Table> = [
    makeTitle(`平面結構學詳解報告書 — ${titleName}`),
    makeSubtitle(
      `匯出日期：${today} ｜ 系統版本：${APP_VERSION} ｜ 單位制：${model.unitSystem} ｜ 包含解法：${selectedLabels || '僅總表'}`
    ),
  ];

  // Section 1: Problem definition
  children.push(makeH1('一、題目模型與輸入條件'));
  if (model.description) {
    children.push(makeBody(`題目說明：${model.description}`));
  }

  children.push(
    makeTable(
      ['基本參數項目', '設定值'],
      [
        ['參考抗彎剛度 EI₀', `${fmtNum(model.baseEI, 2)} ${mUnit}·m`],
        ['參考軸向剛度 EA₀', `${fmtNum(model.baseEA, 2)} ${fUnit}`],
        ['軸向變形假設', model.ignoreAxialDeformation ? '忽略軸向變形（EA → ∞，標準考題假設）' : '計入軸向變形（完整 FEM）'],
        ['節點數 / 桿件數', `${staticCheck.nodeCount} 節點 / ${staticCheck.memberCount} 桿件`],
        [
          '靜不定度 r',
          `r = ${staticCheck.staticIndeterminacy}（總靜不定度 ${staticCheck.totalStaticIndeterminacy}，彎矩靜不定度 ${staticCheck.flexuralIndeterminacy}，軸向贅力 ${staticCheck.axialIndeterminacy}）`,
        ],
        [
          '動不定度（不計軸向）',
          `${staticCheck.kinematicIndeterminacyInext}（自由轉角 ${staticCheck.freeRotationCount} + 獨立側移模態 ${staticCheck.swayModeCount}）`,
        ],
      ]
    )
  );

  children.push(makeH2('1.1 節點座標、支承與彈簧設定'));
  children.push(
    makeTable(
      ['節點', 'X (m)', 'Y (m)', '支承型式', '內部接頭', '彈簧剛度 (kx / ky / kθ)'],
      model.nodes.map((n) => {
        const sp: string[] = [];
        if ((n.springKx ?? 0) > 0) sp.push(`kx=${fmtNum(n.springKx!, 1)}`);
        if ((n.springKy ?? 0) > 0) sp.push(`ky=${fmtNum(n.springKy!, 1)}`);
        if ((n.springKtheta ?? 0) > 0) sp.push(`kθ=${fmtNum(n.springKtheta!, 1)}`);
        return [
          n.id,
          fmtNum(n.x, 2),
          fmtNum(n.y, 2),
          SUPPORT_LABELS[n.support] ?? n.support,
          RELEASE_LABELS[getEffectiveInternalJoint(n)],
          sp.length > 0 ? sp.join(', ') : '無',
        ];
      }),
      { compact: true }
    )
  );

  children.push(makeH2('1.2 桿件幾何與端點釋放'));
  children.push(
    makeTable(
      result.truss.applicable
        ? ['桿件', '起點 → 終點', '長度 L (m)', '傾角 (°)', '相對面積 A/A₀', '起端釋放', '終端釋放']
        : ['桿件', '起點 → 終點', '長度 L (m)', '傾角 (°)', '相對慣性矩 I/I₀', '起端釋放', '終端釋放'],
      result.members.map((m) => [
        m.memberId,
        `${m.startNodeId} → ${m.endNodeId}`,
        fmtNum(m.length, 3),
        fmtNum((m.angleRad * 180) / Math.PI, 1),
        result.truss.applicable
          ? m.tensionOnly
            ? `${fmtNum(m.aRel, 2)}A (${m.isSlack ? '只受拉・鬆弛' : '只受拉'})`
            : `${fmtNum(m.aRel, 2)}A`
          : m.tensionOnly
            ? m.isSlack
              ? `只受拉桿 (${fmtNum(m.aRel, 2)}A · 受壓鬆弛 N=0)`
              : `只受拉桿 (${fmtNum(m.aRel, 2)}A · 受拉有效)`
            : m.isAxial
              ? `軸力桿 (${fmtNum(m.aRel, 2)}A · 計EA)`
              : m.isRigid
                ? '∞ (剛性桿)'
                : fmtNum(m.iRel, 2),
        RELEASE_LABELS[m.releaseStart],
        RELEASE_LABELS[m.releaseEnd],
      ]),
      { compact: true }
    )
  );

  if (result.tensionOnlySummary?.hasTensionOnlyMembers) {
    const ts = result.tensionOnlySummary;
    const firstStep = ts.steps[0];
    const finalStep = ts.steps[ts.steps.length - 1];
    const globalRetPct =
      finalStep?.globalStiffnessRetentionRatio !== undefined
        ? `${fmtNum(finalStep.globalStiffnessRetentionRatio * 100, 1)}%`
        : '—';
    const ampStr =
      ts.queryDispAmplificationRatio != null
        ? `${fmtNum(ts.queryDispAmplificationRatio, 3)}×`
        : '—';

    children.push(
      makeCallout(
        `只受拉桿件非線性迭代分析（共 ${ts.iterations} 次迭代${ts.converged ? '收斂' : '未完全收斂'}）：靜不定度由初始 r⁽¹⁾ = ${ts.initialStaticIndeterminacy} 降階為有效結構 r_eff = ${ts.effectiveStaticIndeterminacy}；整體等效剛度保留率 η_K = ${globalRetPct}（指定變位放大比 ${ampStr}）。受拉有效桿件：「${
          ts.activeMemberIds.length > 0 ? ts.activeMemberIds.join('、') : '無'
        }」；受壓鬆弛退出工作桿件（N = 0）：「${
          ts.slackMemberIds.length > 0 ? ts.slackMemberIds.join('、') : '無'
        }」。${ts.warning ? `（警告：${ts.warning}）` : ''}`,
        ts.converged ? 'note' : 'warning'
      )
    );

    if (ts.steps.length > 0) {
      children.push(makeH2('1.2.1 只受拉桿件結構矩陣剛度退化迭代歷程'));
      children.push(
        makeBody(
          '矩陣勁度法採用事件驅動迭代（Active-Set Stiffness Degradation）：第 1 步先假設所有只受拉桿件皆有效並組裝初始勁度矩陣 [K_ff⁽¹⁾]；若檢核出桿件受壓（N < 0），則自勁度矩陣移除其元素貢獻 [T_e]^T [k_e] [T_e] 並重新求解，直至所有留存只受拉桿皆受拉且所有鬆弛桿均呈縮短（ΔL ≤ 0）。整體等效剛度保留率以外力總功比值 η_K⁽ᵏ⁾ = W⁽¹⁾ / W⁽ᵏ⁾ 評估，不受忽略軸向變形懲罰係數干擾。'
        )
      );
      children.push(
        makeFormula(
          '[K_ff^(k)] = [K_梁柱] + Σ_{e ∈ A^(k)} [T_e]^T [k_e] [T_e],   η_K^(k) = W^(1) / W^(k),   W^(k) = ½ {P_f}^T {D_f^(k)}'
        )
      );

      children.push(
        makeTable(
          [
            '迭代 k',
            '靜不定度 r',
            `有效拉桿剛度 Σ(EA/L) (${fUnit}/m)`,
            '整體剛度保留率 η_K',
            '指定節點變位',
            '各只受拉桿狀態與軸力',
            '退化判定說明',
          ],
          ts.steps.map((st) => {
            const qDispStr = st.queryDisp
              ? `${st.queryDisp.dof === 'theta' ? fmtNum(-st.queryDisp.value * 1000, 4) : fmtNum(st.queryDisp.value * 1000, 4)} ${st.queryDisp.dof === 'theta' ? 'mrad' : 'mm'}`
              : '—';
            const membersSummary = st.memberStates
              .map((ms) => {
                const tag =
                  ms.status === 'tension_active'
                    ? '受拉有效'
                    : ms.status === 'compression_triggered'
                      ? '受壓退位'
                      : ms.status === 'slack_inactive'
                        ? '鬆弛退出'
                        : '重新拉緊';
                return `${ms.memberId}:${tag}(N=${fmtNum(ms.axialForce, 2)}${fUnit})`;
              })
              .join('；');
            return [
              `第 ${st.iteration} 步`,
              `r = ${st.staticIndeterminacy}`,
              fmtNum(st.activeTensionAxialStiffnessSum, 1),
              st.globalStiffnessRetentionRatio !== undefined
                ? `${fmtNum(st.globalStiffnessRetentionRatio * 100, 1)}%`
                : '—',
              qDispStr,
              membersSummary || '—',
              st.actionNote,
            ];
          }),
          { compact: true }
        )
      );

      if (ts.steps.length > 1 && firstStep && finalStep && firstStep.nodeDisplacements.length > 0) {
        children.push(makeH2('1.2.2 剛度退化前後節點變位對照與贅力／虛功說明'));
        children.push(
          makeBody(
            `鬆弛桿件退出勁度矩陣後，結構之靜不定度由 r = ${ts.initialStaticIndeterminacy} 降階為有效靜不定度 r_eff = ${ts.effectiveStaticIndeterminacy}。贅力法（諧合變位法／卡氏第二定理）僅能於「有效收斂結構」中選取 r_eff 個獨立贅力（包含受拉有效之拉桿軸力，惟鬆弛桿因 N = 0 不得選為贅力），節點變位則依虛功法 Δ = ∫(M·m̄/EI)dx + Σ_{有效拉桿}(N·n̄·L/EA) 計算（鬆弛桿之軸向內力功為 0），與矩陣法 {D_f} = [K_ff^eff]⁻¹{P_f} 精確吻合。`
          )
        );
        const finalMap = new Map(finalStep.nodeDisplacements.map((d) => [d.nodeId, d]));
        children.push(
          makeTable(
            [
              '節點',
              '初始 ux (mm)',
              '退化後 ux (mm)',
              '初始 uy (mm)',
              '退化後 uy (mm)',
              '初始 θ (mrad, ↻+)',
              '退化後 θ (mrad, ↻+)',
              '位移放大比',
            ],
            firstStep.nodeDisplacements.map((initD) => {
              const finD = finalMap.get(initD.nodeId) ?? initD;
              const mag0 = Math.hypot(initD.ux, initD.uy);
              const mag1 = Math.hypot(finD.ux, finD.uy);
              const ratioStr =
                mag0 > 1e-10
                  ? `${fmtNum(mag1 / mag0, 3)}×`
                  : Math.abs(initD.theta) > 1e-10
                    ? `${fmtNum(Math.abs(finD.theta) / Math.abs(initD.theta), 3)}×`
                    : '—';
              return [
                initD.nodeId,
                fmtNum(initD.ux * 1000, 4),
                fmtNum(finD.ux * 1000, 4),
                fmtNum(initD.uy * 1000, 4),
                fmtNum(finD.uy * 1000, 4),
                fmtNum(-initD.theta * 1000, 4),
                fmtNum(-finD.theta * 1000, 4),
                ratioStr,
              ];
            }),
            { compact: true }
          )
        );
      }
    }
  }

  children.push(makeH2('1.3 外力載重清單'));
  const loadRows: string[][] = [];
  for (const nl of model.nodalLoads) {
    if (Math.abs(nl.fx) < 1e-9 && Math.abs(nl.fy) < 1e-9 && Math.abs(nl.mz) < 1e-9) continue;
    loadRows.push([
      '節點外力',
      `節點 ${nl.nodeId}`,
      `Fx=${fmtNum(nl.fx, 2)} ${fUnit}(→+), Fy=${fmtNum(nl.fy, 2)} ${fUnit}(↑+), Mz=${fmtNum(nl.mz, 2)} ${mUnit}(↻+)`,
    ]);
  }
  const memberLenMap = new Map(result.members.map((m) => [m.memberId, m.length]));
  for (const ml of model.memberLoads) {
    let desc = '';
    if (ml.type === 'udl') {
      const mLen = memberLenMap.get(ml.memberId) ?? 0;
      const iv = mLen > 1e-6 ? getUdlInterval(ml, mLen) : { a: 0, b: 0, isPartial: false };
      const rangeNote = iv.isPartial ? `，區間 [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)} m]` : '';
      desc = `均佈載重 w=${fmtNum(ml.w, 2)} ${fUnit}/m${rangeNote}（${LOAD_DIR_LABELS[ml.direction]}）`;
    } else if (ml.type === 'linear') {
      const mLen = memberLenMap.get(ml.memberId) ?? 0;
      const iv = mLen > 1e-6 ? getUdlInterval(ml, mLen) : { a: 0, b: 0, isPartial: false };
      const rangeNote = iv.isPartial ? `，區間 [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)} m]` : '';
      desc = `線性載重 w₁=${fmtNum(ml.w, 2)} → w₂=${fmtNum(ml.w2 ?? 0, 2)} ${fUnit}/m${rangeNote}（${LOAD_DIR_LABELS[ml.direction]}）`;
    } else if (ml.type === 'point') {
      desc = `集中力 P=${fmtNum(ml.w, 2)} ${fUnit} 於 a=${fmtNum(ml.a ?? 0, 2)} m（${LOAD_DIR_LABELS[ml.direction]}）`;
    } else if (ml.type === 'moment') {
      desc = `集中彎矩 M=${fmtNum(ml.w, 2)} ${mUnit} (↻+) 於 a=${fmtNum(ml.a ?? 0, 2)} m`;
    } else {
      const mLen = memberLenMap.get(ml.memberId) ?? 0;
      const iv = mLen > 1e-6 ? getUdlInterval(ml, mLen) : { a: 0, b: 0, isPartial: false };
      const rangeNote = iv.isPartial ? `，區間 [${fmtNum(iv.a, 2)}~${fmtNum(iv.b, 2)} m]` : '';
      desc = `均佈彎矩 m=${fmtNum(ml.w, 2)} ${mUnit}/m${rangeNote} (↻+)`;
    }
    loadRows.push(['桿件載重', `桿件 ${ml.memberId}`, desc]);
  }
  if (loadRows.length === 0) {
    children.push(makeBody('目前無施加任何外力載重。'));
  } else {
    children.push(makeTable(['類別', '作用位置', '載重內容'], loadRows));
  }

  // Optional diagrams
  if (diagramImages.length > 0) {
    children.push(makeH1('二、結構幾何與內力分析圖'));
    for (const img of diagramImages) {
      children.push(
        makeH2(img.title),
        makeImageParagraph(img, { before: 60, after: 140 })
      );
    }
  }

  // Optional summary tables
  if (includeSummary) {
    const secLabel = diagramImages.length > 0 ? '三、' : '二、';
    children.push(makeH1(`${secLabel}靜力平衡檢核、反力、變位與內力總表`));
    children.push(
      makeBody(
        `整體靜力平衡殘差檢核：ΣFx = ${fmtNum(staticCheck.sumFx, 5)} ${fUnit}，ΣFy = ${fmtNum(staticCheck.sumFy, 5)} ${fUnit}，ΣMz = ${fmtNum(staticCheck.sumMz, 5)} ${mUnit}（精確滿足平衡）。`
      )
    );

    const reactionNodes = result.nodes.filter(
      (n) =>
        n.support !== 'free' ||
        n.springKx > 0 ||
        n.springKy > 0 ||
        n.springKtheta > 0 ||
        Math.abs(n.rx) > 1e-6 ||
        Math.abs(n.ry) > 1e-6 ||
        Math.abs(n.mz) > 1e-6
    );
    children.push(makeH2('支承與彈簧反力表'));
    children.push(
      makeTable(
        ['節點', '支承型式', `Rx (${fUnit}, →+)`, `Ry (${fUnit}, ↑+)`, `Mz (${mUnit}, ↻+)`],
        reactionNodes.map((n) => [
          n.nodeId,
          SUPPORT_LABELS[n.support] ?? n.support,
          fmtNum(n.rx, 3),
          fmtNum(n.ry, 3),
          fmtNum(-n.mz, 3),
        ])
      )
    );

    children.push(makeH2('節點變位與轉角表'));
    children.push(
      makeTable(
        ['節點', 'ux (mm, →+)', 'uy (mm, ↑+)', 'θ (mrad, ↻+)'],
        result.nodes.map((n) => [
          n.nodeId,
          fmtNum(n.ux * 1000, 4),
          fmtNum(n.uy * 1000, 4),
          fmtNum(-n.theta * 1000, 4),
        ])
      )
    );

    children.push(makeH2('各桿件桿端力與彎矩／剪力極值表'));
    children.push(
      makeTable(
        [
          '桿件',
          `M_ij (${mUnit}, ↻+)`,
          `M_ji (${mUnit}, ↻+)`,
          `V_i (${fUnit})`,
          `V_j (${fUnit})`,
          `N (${fUnit}, 拉+)`,
          `最大正彎矩 (${mUnit})`,
          `最大負彎矩 (${mUnit})`,
        ],
        result.members.map((m) => [
          `${m.memberId} (${m.startNodeId}→${m.endNodeId})${
            m.tensionOnly ? (m.isSlack ? ' [只受拉・鬆弛]' : ' [只受拉]') : ''
          }`,
          fmtNum(-m.endForcesLocal[2], 3),
          fmtNum(-m.endForcesLocal[5], 3),
          fmtNum(m.endForcesLocal[1], 3),
          fmtNum(m.endForcesLocal[4], 3),
          m.isSlack ? '0 (鬆弛)' : fmtNum(cleanZero(-m.endForcesLocal[0], 1e-6), 3),
          `${fmtNum(m.maxPosM.value, 2)} @${fmtNum(m.maxPosM.x, 2)}m`,
          `${fmtNum(m.maxNegM.value, 2)} @${fmtNum(m.maxNegM.x, 2)}m`,
        ]),
        { compact: true }
      )
    );
  }

  // Optional symbolic algebraic solution section (代數載重 P, w 解析解)
  if (result.symbolic?.active) {
    const sym = result.symbolic;
    children.push(makeH1(`代數載重解析解總表（變數：${sym.symbols.join('、')}）`, true));
    children.push(
      makeCallout(
        `本題採用線性疊加單位基底法求得精確分數解析解（圖示預覽值：${sym.symbols
          .map((s) => `${s} = ${fmtNum(sym.previewValues[s] ?? 1, 2)}`)
          .join('、')}）。`,
        'note'
      )
    );
    children.push(makeH2('1. 支承反力代數解（Rx →正 · Ry ↑正 · Mz ↺正）'));
    children.push(
      makeTable(
        ['節點', '支承型式', 'Rx', 'Ry', 'Mz'],
        sym.nodes
          .filter((n) => {
            const orig = result.nodes.find((x) => x.nodeId === n.nodeId);
            return (
              n.support !== 'free' ||
              (orig && (orig.springKx > 0 || orig.springKy > 0 || orig.springKtheta > 0))
            );
          })
          .map((n) => [
            n.nodeId,
            SUPPORT_LABELS[n.support] ?? n.support,
            n.rx.text,
            n.ry.text,
            n.mz.text,
          ])
      )
    );
    children.push(makeH2('2. 桿端內力代數解（梁符號約定：M 下側受拉為正 · N 拉力為正）'));
    children.push(
      makeTable(
        ['桿件', 'M 起端', 'M 終端', 'V 起端', 'V 終端', 'N 起端', 'N 終端'],
        sym.members.map((m) => [
          m.isAxial ? `${m.memberId} [軸力]` : m.isRigid ? `${m.memberId} [EI=∞]` : m.memberId,
          m.mStart.text,
          m.mEnd.text,
          m.vStart.text,
          m.vEnd.text,
          m.nStart.text,
          m.nEnd.text,
        ]),
        { compact: true }
      )
    );
    children.push(makeH2('3. 節點變位代數解（以基準抗彎剛度 EI₀ 表示）'));
    children.push(
      makeTable(
        ['節點', '水平位移 ux', '垂直位移 uy', '轉角 θ'],
        sym.nodes.map((n) => [n.nodeId, n.uxEI.text, n.uyEI.text, n.thetaEI.text])
      )
    );
  }

  // Optional symmetry section
  if (includeSymmetry && result.symmetry?.isSymmetric) {
    const sym = result.symmetry;
    children.push(makeH1('對稱／反對稱半結構濃縮分析', true));
    children.push(
      makeBody(sym.summaryText, { bold: true }),
      makeBody(`對稱軸位置：x = ${fmtNum(sym.axisX ?? 0, 2)} m ｜ 考場建議：${sym.examRecommendation}`),
      makeBody(
        `複雜度濃縮效果：位移法 DOF 由 ${sym.fullDispDofCount} 降至 ${sym.reducedMaxDispDof}；力法靜不定度由 ${sym.fullForceIndeterminacy} 降至 ${sym.reducedMaxForceIndeterminacy}。`
      )
    );

    if (sym.decompositionNotes.length > 0) {
      children.push(makeH2('載重對稱／反對稱分解說明'));
      for (const note of sym.decompositionNotes) {
        children.push(makeBody(`• ${note}`, { indent: 220 }));
      }
    }

    if (sym.symmetricHalf) {
      appendHalfStructureNote(children, sym.symmetricHalf, selectedMethods);
    }
    if (sym.antisymmetricHalf) {
      appendHalfStructureNote(children, sym.antisymmetricHalf, selectedMethods);
    }

    if (sym.superpositionRows.length > 0) {
      children.push(makeH2('半結構疊加還原原結構桿端彎矩檢核表'));
      children.push(
        makeTable(
          [
            '桿件',
            '疊加規則',
            `M_ij(對稱)`,
            `M_ij(反對稱)`,
            `M_ij(原結構)`,
            `M_ji(對稱)`,
            `M_ji(反對稱)`,
            `M_ji(原結構)`,
          ],
          sym.superpositionRows.map((r) => [
            `${r.memberId} (${r.startNodeId}→${r.endNodeId})`,
            r.ruleNote,
            fmtNum(r.symIJ, 2),
            fmtNum(r.antiIJ, 2),
            fmtNum(r.fullIJ, 2),
            fmtNum(r.symJI, 2),
            fmtNum(r.antiJI, 2),
            fmtNum(r.fullJI, 2),
          ]),
          { compact: true }
        ),
        makeBody(
          `疊加還原與全結構精確解之最大誤差：${sym.maxSuperpositionError.toExponential(3)} ${mUnit}。`,
          { color: '475569' }
        )
      );
    }
  }

  // Selected Solution Methods
  selectedMethods.forEach((methodId, idx) => {
    const prefix = `解法 ${idx + 1}：`;
    // If full structure force method is inapplicable due to high indeterminacy,
    // but symmetry half-structure IS applicable, print both the warning and the reduced half-structure derivations!
    const isForceMethod =
      methodId === 'consistent_deformation' ||
      methodId === 'least_work' ||
      methodId === 'unit_load' ||
      methodId === 'castigliano';

    if (isForceMethod && !result.forceEnergy.applicable && result.symmetry?.isSymmetric) {
      const halves = [result.symmetry.symmetricHalf, result.symmetry.antisymmetricHalf].filter(
        (h): h is SymmetryHalfSolution => Boolean(h && h.analysis.forceEnergy.applicable)
      );
      if (halves.length > 0) {
        appendMethodToDoc(children, result, methodId, prefix, stepImages, castiglianoConfig);
        children.push(
          makeBody(
            '註：原結構靜不定度較高，以下自動附上對稱／反對稱半結構之考場可手算詳解：',
            { bold: true, color: '1D4ED8' }
          )
        );
        for (const half of halves) {
          appendMethodToDoc(children, half.analysis, methodId, `${prefix}${half.title} — `);
        }
        return;
      }
    }

    appendMethodToDoc(children, result, methodId, prefix, stepImages, castiglianoConfig);
  });

  // Influence Line Analysis Section (High-Resolution 300-DPI Influence Line Diagrams)
  if (influenceLineItems.length > 0) {
    children.push(makeH1('影響線分析與高解析度影響線圖表（Influence Line）', true));
    children.push(
      makeBody(
        `本節依單位移動載重法與 Müller-Breslau 原理，計算結構沿主移動載重路徑之精確影響線 η(x)（包含黃金分割法極值精化與斷面跳躍點解析），共收錄 ${influenceLineItems.length} 組關鍵影響線圖表與包絡指標。`
      )
    );
    children.push(
      makeTable(
        ['影響線目標', '載重路徑', '結構性質', '最大正影響值 max η⁺', '最大負影響值 max η⁻', '正／負面積 (A⁺ / A⁻)'],
        influenceLineItems.map(({ il }) => [
          il.targetTitle,
          il.path.label,
          il.isStaticallyDeterminate ? '靜定（線性）' : '靜不定（曲線）',
          `+${fmtNum(il.maxPositive.eta, 4)} @ x=${fmtNum(il.maxPositive.x, 3)}m`,
          `${fmtNum(il.maxNegative.eta, 4)} @ x=${fmtNum(il.maxNegative.x, 3)}m`,
          `+${fmtNum(il.positiveArea, 3)} / ${fmtNum(il.negativeArea, 3)} ${il.areaUnit}`,
        ])
      )
    );

    influenceLineItems.forEach(({ il, image }, idx) => {
      children.push(makeH2(`影響線 ${idx + 1}：${il.targetTitle}`));
      children.push(
        makeBody(
          `移動載重路徑：${il.path.label}（總長 ${fmtNum(il.path.totalLength, 2)} m）｜ 影響值單位：${il.ordinateUnit} ｜ 淨影響面積：${fmtNum(il.netArea, 3)} ${il.areaUnit}`
        )
      );
      children.push(
        makeImageParagraph(
          {
            title: image.title,
            data: image.bytes,
            width: image.width,
            height: image.height,
          },
          { before: 60, after: 120 }
        )
      );
      if (il.mullerBreslauSteps.length > 0) {
        children.push(
          makeBody(`Müller-Breslau 定性／定量檢核（${il.mullerBreslauTitle}）：`, {
            bold: true,
            color: '1D4ED8',
          })
        );
        for (const step of il.mullerBreslauSteps.slice(0, 4)) {
          children.push(makeBody(`• ${step}`, { indent: 240 }));
        }
      }
      if (il.controlPoints.length > 0) {
        children.push(
          makeTable(
            ['關鍵點', '座標 x (m)', `影響值 η(x) (${il.ordinateUnit})`, '力學說明'],
            il.controlPoints.slice(0, 12).map((cp) => [
              cp.label,
              fmtNum(cp.x, 3),
              `${cp.eta >= 0 ? '+' : ''}${fmtNum(cp.eta, 4)}`,
              cp.note,
            ])
          )
        );
      }
    });
  }

  // Footer note
  children.push(makeFooterParagraph(`— 平面結構學解題系統（${APP_VERSION}）自動產生 —`));

  // Clean out unused PageBreak import warning check
  void PageBreak;

  return { children, titleName, selectedLabels };
}

/**
 * Pure builder returning a `docx.Document` instance.
 * Separated from browser download logic so it can be unit-tested in Node.
 */
export function buildFrameWordDocument(options: FrameWordExportOptions): Document {
  const { children, titleName, selectedLabels } = buildFrameWordChildren(options);
  const { result, selectedMethods, includeSummary, includeSymmetry } = options;
  const { model, staticCheck } = result;
  const { fUnit, mUnit } = getUnits(result);
  const today = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const chapters: Array<{ no: string; title: string; detail?: string }> = [
    {
      no: 'Ch.1',
      title: '題目模型與輸入條件',
      detail: `${staticCheck.nodeCount} 節點 / ${staticCheck.memberCount} 桿件、支承、釋放與載重明細`,
    },
  ];
  let chIdx = 2;
  if (includeSummary) {
    chapters.push({
      no: `Ch.${chIdx++}`,
      title: '結構分析總表（支承反力、桿端內力、節點變位）',
      detail: '含整體平衡校核與各桿端 M / V / N 極值整理',
    });
  }
  if (includeSymmetry && result.symmetry?.isSymmetric) {
    chapters.push({
      no: `Ch.${chIdx++}`,
      title: '對稱性／反對稱性簡化分析',
      detail: '對稱軸判別、半結構模型與內力還原',
    });
  }
  for (const methodId of selectedMethods) {
    const meta = FRAME_EXPORT_METHODS.find((m) => m.id === methodId);
    chapters.push({
      no: `Ch.${chIdx++}`,
      title: `${meta?.label ?? methodId} 詳解推導`,
      detail: meta?.shortDesc ?? '完整公式推導與數值代入計算',
    });
  }
  if (options.diagramImages && options.diagramImages.length > 0) {
    chapters.push({
      no: `Ch.${chIdx++}`,
      title: '結構內力與變形附圖（高解析圖表）',
      detail: `共嵌入 ${options.diagramImages.length} 張向量高解析內力圖／變形圖`,
    });
  }
  if (options.influenceLineItems && options.influenceLineItems.length > 0) {
    chapters.push({
      no: `Ch.${chIdx++}`,
      title: '影響線（Influence Line）分析與 Müller-Breslau 檢核',
      detail: `共 ${options.influenceLineItems.length} 組影響線圖表與關鍵影響值表`,
    });
  }

  const figureTitles: string[] = [];
  if (options.diagramImages) {
    for (const img of options.diagramImages) {
      if (img.title) figureTitles.push(img.title);
    }
  }
  if (options.stepImages) {
    const stepImgCount = Object.keys(options.stepImages).length;
    if (stepImgCount > 0) {
      figureTitles.push(`求解步驟自由體與分系統示意圖（共 ${stepImgCount} 張）`);
    }
  }
  if (options.influenceLineItems) {
    for (const il of options.influenceLineItems) {
      figureTitles.push(`影響線圖：${il.il.targetTitle}`);
    }
  }

  const coverChildren = buildEngineeringCoverPage({
    classificationBadge: '2D STRUCTURAL ANALYSIS CALCULATION BOOK · 平面結構學詳解計算書',
    documentCode: `DOC-FRAME-2D`,
    title: '平面結構學詳解計算報告書',
    subtitle: '2D Planar Frame & Truss Structural Analysis — Full Formula Derivation & Equilibrium Verification',
    designCode: '古典結構力學（位移法／力法／能量法／桁架專法）暨矩陣直接勁度法雙重校核',
    projectName: titleName,
    overallStatus: 'INFO',
    overallStatusText: `r = ${staticCheck.staticIndeterminacy} · 分析與平衡校核完成`,
    dateStr: today,
    metadata: [
      { label: '題目／模型名稱', value: titleName },
      { label: '計 算 日 期', value: today },
      { label: '單 位 制', value: `${model.unitSystem}（力 ${fUnit} / 彎矩 ${mUnit}）` },
      {
        label: '軸向變形假設',
        value: model.ignoreAxialDeformation ? '忽略軸向變形 (EA→∞)' : '計入軸向變形 (完整 FEM)',
      },
      { label: '參考剛度 EI₀ / EA₀', value: `${fmtNum(model.baseEI, 2)} / ${fmtNum(model.baseEA, 2)}` },
      { label: '含 括 解 法', value: selectedLabels || '結構分析總表' },
      { label: '軟 體 版 本', value: APP_VERSION },
      { label: '方程式格式', value: 'Microsoft Word 原生 OMML 數學方程式' },
    ],
    kpis: [
      {
        label: '結構規模 (節點/桿件)',
        value: `${staticCheck.nodeCount} / ${staticCheck.memberCount}`,
        subtext: result.truss.applicable ? '平面桁架系統' : '平面梁／剛架系統',
        tone: 'navy',
      },
      {
        label: '靜不定度 r',
        value: `r = ${staticCheck.staticIndeterminacy}`,
        subtext: staticCheck.staticIndeterminacy === 0 ? '靜定結構' : `彎矩 ${staticCheck.flexuralIndeterminacy} / 軸向 ${staticCheck.axialIndeterminacy}`,
        tone: 'sky',
      },
      {
        label: '動不定度 (不計軸向)',
        value: `${staticCheck.kinematicIndeterminacyInext} DOF`,
        subtext: `轉角 ${staticCheck.freeRotationCount} + 側移 ${staticCheck.swayModeCount}`,
        tone: 'navy',
      },
      {
        label: '收錄解析解法',
        value: `${selectedMethods.length} 種`,
        subtext: figureTitles.length > 0 ? `附 ${figureTitles.length} 項高解析圖表` : '含完整方程式推導',
        tone: 'pass',
      },
    ],
    chapters,
    figures: figureTitles.length > 0 ? figureTitles : undefined,
    disclaimer:
      '本計算書採原生 Microsoft Word OMML 數學方程式與高解析向量圖表輸出，各古典解析解法之最終反力、桿端內力與節點變位皆與直接勁度法矩陣解完成數值校核。',
  });

  return new Document({
    creator: '結構工程計算平台 — 平面結構學解題系統',
    title: titleName,
    description: `平面結構學詳解報告書（${selectedLabels}）`,
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 900, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `平面結構學詳解計算書｜${titleName}`,
            `DOC-FRAME-2D · ${model.unitSystem}`
          ),
        },
        footers: {
          default: buildEngineeringFooter(
            `平面結構學解題系統（${APP_VERSION}）· 結構分析與公式推導計算書`
          ),
        },
        children: [...coverChildren, ...children],
      },
    ],
  });
}

/**
 * Generates a clean white-background SVG string of the frame (structure / moment / shear)
 * directly from FrameAnalysisResult so diagrams can be embedded into Word regardless of active tab.
 */
function buildStandaloneDiagramSvg(
  result: FrameAnalysisResult,
  mode: 'structure' | 'moment' | 'shear' | 'axial' | 'deformed'
): string {
  const nodes = result.model.nodes;
  const members = result.members;
  const { fUnit, mUnit } = getUnits(result);
  const W = 820;
  const H = 440;
  const padX = 105;
  const padY = 82;

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs, 0);
  const maxX = Math.max(...xs, 1);
  const minY = Math.min(...ys, 0);
  const maxY = Math.max(...ys, 1);
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const scale = Math.min((W - 2 * padX) / spanX, (H - 2 * padY) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toX = (x: number) => W / 2 + (x - cx) * scale;
  const toY = (y: number) => H / 2 - (y - cy) * scale;

  let maxVal = 1e-6;
  let maxDispM = 1e-9;
  if (mode === 'moment') {
    for (const m of members) {
      for (const s of m.samples) maxVal = Math.max(maxVal, Math.abs(s.M));
    }
  } else if (mode === 'shear') {
    for (const m of members) {
      for (const s of m.samples) maxVal = Math.max(maxVal, Math.abs(s.V));
    }
  } else if (mode === 'deformed') {
    for (const m of members) {
      for (const s of m.samples) {
        maxDispM = Math.max(maxDispM, Math.hypot(s.ux, s.uy));
      }
    }
    for (const nr of result.nodes) {
      maxDispM = Math.max(maxDispM, Math.hypot(nr.ux, nr.uy));
    }
  }
  const diagPx = 54;
  const defScalePx = maxDispM > 1e-9 ? 46 / maxDispM : 0;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<defs><marker id="word-react-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#059669"/></marker></defs>`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="none" stroke="#E2E8F0" stroke-width="1"/>`,
  ];

  // Title caption inside diagram
  const cap =
    mode === 'structure'
      ? `結構幾何、支承與外載重簡圖（單位：${fUnit}, ${mUnit}）`
      : mode === 'axial'
        ? `${result.truss.applicable ? '桁架' : '結構'}軸力圖 AFD 與支承反力標註（單位：${fUnit}）`
        : mode === 'moment'
          ? `彎矩圖 BMD（單位：${mUnit}，繪於受壓側／壓力區）`
          : mode === 'deformed'
            ? `彈性變形曲線圖（最大位移 δ_max = ${fmtNum(maxDispM * 1000, 3)} mm，視覺放大繪製）`
            : `剪力圖 SFD（單位：${fUnit}）`;
  parts.push(
    `<text x="16" y="24" font-family="Microsoft JhengHei, sans-serif" font-size="13" font-weight="700" fill="#1E3A8A">${cap}</text>`
  );
  if (mode === 'axial') {
    parts.push(
      `<text x="${W - 16}" y="24" text-anchor="end" font-family="Microsoft JhengHei, sans-serif" font-size="11" font-weight="600" fill="#475569">` +
        `<tspan fill="#0284C7">■ 藍：拉力 (T)</tspan>  ` +
        `<tspan fill="#DC2626">■ 紅：壓力 (C)</tspan>  ` +
        `<tspan fill="#64748B">┅ 灰：零力 (0)</tspan>  ` +
        `<tspan fill="#059669">→ 綠：支承反力</tspan>` +
      `</text>`
    );
  } else if (mode === 'deformed') {
    parts.push(
      `<text x="${W - 16}" y="24" text-anchor="end" font-family="Microsoft JhengHei, sans-serif" font-size="11" font-weight="600" fill="#475569">` +
        `<tspan fill="#94A3B8">┅ 灰虛線：原結構</tspan>  ` +
        `<tspan fill="#7C3AED">━ 紫實線：變形後曲線</tspan>` +
      `</text>`
    );
  }

  // Deformed elastic curve overlay
  if (mode === 'deformed') {
    let peakX = 0;
    let peakY = 0;
    let peakMm = 0;
    for (const m of members) {
      if (m.samples.length < 2) continue;
      const dPts = m.samples
        .map((s) => {
          const sx = toX(s.gx) + s.ux * defScalePx;
          const sy = toY(s.gy) - s.uy * defScalePx;
          const magMm = Math.hypot(s.ux, s.uy) * 1000;
          if (magMm > peakMm) {
            peakMm = magMm;
            peakX = sx;
            peakY = sy;
          }
          return `${sx.toFixed(1)},${sy.toFixed(1)}`;
        })
        .join(' ');
      parts.push(
        `<polyline points="${dPts}" fill="none" stroke="#7C3AED" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    }
    if (peakMm > 1e-4) {
      const lbl = `δ_max = ${fmtNum(peakMm, 3)} mm`;
      const bw = Math.max(106, lbl.length * 6.8 + 12);
      const bx = Math.max(18, Math.min(W - bw - 18, peakX - bw / 2));
      const by = Math.max(40, peakY - 26);
      parts.push(
        `<circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="4.2" fill="#7C3AED" stroke="#FFFFFF" stroke-width="1.6"/>`,
        `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="18" rx="4" fill="#F5F3FF" stroke="#C4B5FD" stroke-width="1"/>`,
        `<text x="${(bx + bw / 2).toFixed(1)}" y="${(by + 12.5).toFixed(1)}" text-anchor="middle" font-family="Consolas, monospace" font-size="10" font-weight="700" fill="#6D28D9">${lbl}</text>`
      );
    }
  }

  // Diagram fills for M or V
  if (mode === 'moment' || mode === 'shear') {
    const stroke = mode === 'moment' ? '#DC2626' : '#2563EB';
    const fill = mode === 'moment' ? 'rgba(220,38,38,0.16)' : 'rgba(37,99,235,0.16)';
    for (const m of members) {
      if (m.samples.length < 2) continue;
      // Normal vector in SVG coords: local +y is (-sin, cos) in global => (-sin, -cos) in SVG
      // BMD is plotted on the compression side (positive sagging M = top compression => local +y = (-sin, -cos) in SVG)
      const nx = -m.sin;
      const ny = -m.cos;
      const pts: string[] = [];
      const first = m.samples[0];
      const last = m.samples[m.samples.length - 1];
      pts.push(`${toX(first.gx).toFixed(1)},${toY(first.gy).toFixed(1)}`);
      for (const s of m.samples) {
        const val = mode === 'moment' ? s.M : s.V;
        const off = (val / maxVal) * diagPx;
        pts.push(`${(toX(s.gx) + nx * off).toFixed(1)},${(toY(s.gy) + ny * off).toFixed(1)}`);
      }
      pts.push(`${toX(last.gx).toFixed(1)},${toY(last.gy).toFixed(1)}`);
      parts.push(`<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`);

      // Key value labels: endpoints, all interior local extrema/plateaus, and jump discontinuities
      const tx = m.cos;
      const ty = -m.sin;
      const annotationPicks = pickDiagramAnnotationIndices(
        m.samples,
        m.length,
        mode === 'moment' ? 'M' : 'V'
      );
      for (const { index: idx, side, isExtremum } of annotationPicks) {
        const p = m.samples[idx];
        if (!p) continue;
        const val = mode === 'moment' ? p.M : p.V;
        if (Math.abs(val) < 1e-3) continue;
        const curveOff = (val / maxVal) * diagPx;
        const cx = toX(p.gx) + nx * curveOff;
        const cy = toY(p.gy) + ny * curveOff;
        const normalPad = (val >= 0 ? 1 : -1) * (isExtremum ? 13 : 11);
        const tangentShift = side === 'left' ? -12 : side === 'right' ? 12 : 0;
        const lx = cx + nx * normalPad + tx * tangentShift;
        const ly = cy + ny * normalPad + ty * tangentShift;
        parts.push(
          `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isExtremum ? '2.8' : '2.3'}" fill="${stroke}"/>`
        );
        parts.push(
          `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" font-family="Consolas, monospace" font-size="10.5" font-weight="700" fill="${stroke}" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${fmtNum(val, 2)}</text>`
        );
      }
    }
  }

  // Helper to render any non-rigid internal joint symbol in Word SVG
  const renderInternalJointSvg = (
    kind: MemberEndRelease,
    cx: number,
    cy: number,
    angleDeg: number
  ): string => {
    if (kind === 'rigid') return '';
    if (kind === 'hinge') {
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.6" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.9"/>`;
    }
    if (kind === 'semi_rigid') {
      return (
        `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})">` +
        `<circle cx="0" cy="0" r="13.5" fill="#FFFFFF" stroke="#D97706" stroke-width="1.35" stroke-dasharray="3.2 2.2"/>` +
        `<path d="M 1.8 0.0 L 1.9 1.1 L 1.3 2.3 L 0.0 3.1 L -1.7 3.0 L -3.4 1.9 L -4.3 0.0 L -4.1 -2.4 L -2.6 -4.4 L 0.0 -5.6 L 3.0 -5.2 L 5.5 -3.2 L 6.8 0.0 L 6.3 3.6 L 3.8 6.6 L 0.0 8.1 L -4.2 7.3 L -7.7 4.4 L -9.3 0.0 L -8.4 -4.9 L -5.1 -8.8 L 0.0 -10.6 L 5.5 -9.5 L 9.9 -5.7 L 11.8 0.0" fill="none" stroke="#D97706" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="0" cy="0" r="2.0" fill="#D97706"/>` +
        `</g>`
      );
    }
    const tf = `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${(-angleDeg).toFixed(2)})`;
    if (kind === 'roller') {
      return (
        `<g transform="${tf}">` +
        `<rect x="-10.2" y="-7.8" width="20.4" height="15.6" fill="#FFFFFF"/>` +
        `<path d="M -10.5 0 L -10.5 5.8 L 4.2 5.8" fill="none" stroke="#0F172A" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M 10.5 0 L 10.5 -5.8 L -4.2 -5.8" fill="none" stroke="#0F172A" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="0" cy="0" r="4.8" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.8"/>` +
        `</g>`
      );
    }
    if (kind === 'slide_shear') {
      return (
        `<g transform="${tf}">` +
        `<rect x="-7" y="-8" width="14" height="16" fill="#FFFFFF"/>` +
        `<line x1="-6" y1="-8" x2="-6" y2="8" stroke="#0F172A" stroke-width="1.8"/>` +
        `<line x1="6" y1="-8" x2="6" y2="8" stroke="#0F172A" stroke-width="1.8"/>` +
        `<line x1="-6" y1="-4.2" x2="6" y2="-4.2" stroke="#0F172A" stroke-width="1.6"/>` +
        `<line x1="-6" y1="4.2" x2="6" y2="4.2" stroke="#0F172A" stroke-width="1.6"/>` +
        `<circle cx="-6" cy="-4.2" r="1.8" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>` +
        `<circle cx="6" cy="-4.2" r="1.8" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>` +
        `<circle cx="6" cy="4.2" r="1.8" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>` +
        `<circle cx="-6" cy="4.2" r="1.8" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>` +
        `</g>`
      );
    }
    // slide_axial
    return (
      `<g transform="${tf}">` +
      `<rect x="-7.5" y="-7" width="15" height="14" fill="#FFFFFF"/>` +
      `<line x1="-7.5" y1="-5.5" x2="7.5" y2="-5.5" stroke="#0F172A" stroke-width="1.8"/>` +
      `<line x1="-7.5" y1="5.5" x2="7.5" y2="5.5" stroke="#0F172A" stroke-width="1.8"/>` +
      `<circle cx="-3.2" cy="0" r="2.5" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.5"/>` +
      `<circle cx="3.2" cy="0" r="2.5" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.5"/>` +
      `</g>`
    );
  };

  // Determine nodes that draw their non-rigid internal joint directly on the node
  // (explicit node internalJoint, or any non-rigid release shared by collinear members on the same axis)
  const releasePriority: Record<MemberEndRelease, number> = {
    rigid: 0,
    semi_rigid: 1,
    hinge: 2,
    slide_axial: 3,
    slide_shear: 4,
    roller: 5,
  };
  const nodeCenteredJoint = new Map<string, { kind: MemberEndRelease; angleDeg: number }>();
  for (const n of nodes) {
    const incidents = members.filter((m) => m.startNodeId === n.id || m.endNodeId === n.id);
    const angleDeg = incidents[0] ? (incidents[0].angleRad * 180) / Math.PI : 0;
    const nodeJoint: MemberEndRelease = n.internalJoint ?? 'rigid';
    if (nodeJoint !== 'rigid') {
      nodeCenteredJoint.set(n.id, { kind: nodeJoint, angleDeg });
      continue;
    }
    // Truss joint (all incident members are axial two-force bars) or multi-member all-hinged joint:
    // render a single centered pin circle at the node instead of per-member offset circles.
    if (
      incidents.length >= 1 &&
      (incidents.every((m) => m.isAxial) ||
        (incidents.length >= 2 &&
          incidents.every((m) => {
            const rel = m.startNodeId === n.id ? m.releaseStart : m.releaseEnd;
            return rel === 'hinge';
          })))
    ) {
      nodeCenteredJoint.set(n.id, { kind: 'hinge', angleDeg });
      continue;
    }
    if (incidents.length >= 2) {
      const ref = incidents[0];
      const allCollinear = incidents.every(
        (m) => Math.abs(m.cos * ref.sin - m.sin * ref.cos) < 1e-3
      );
      if (allCollinear) {
        let bestRel: MemberEndRelease = 'rigid';
        for (const m of incidents) {
          const rel = m.startNodeId === n.id ? m.releaseStart : m.releaseEnd;
          if (releasePriority[rel] > releasePriority[bestRel]) {
            bestRel = rel;
          }
        }
        if (bestRel !== 'rigid') {
          nodeCenteredJoint.set(n.id, { kind: bestRel, angleDeg });
        }
      }
    }
  }

  // Draw members
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const axialLabelParts: string[] = [];
  for (const m of members) {
    const ni = nodeMap.get(m.startNodeId);
    const nj = nodeMap.get(m.endNodeId);
    if (!ni || !nj) continue;
    const x1 = toX(ni.x);
    const y1 = toY(ni.y);
    const x2 = toX(nj.x);
    const y2 = toY(nj.y);
    if (mode === 'axial') {
      const nVal = cleanZero(m.samples[0]?.N ?? 0, 1e-4);
      const isZero = Math.abs(nVal) < 1e-3;
      const isTension = nVal > 1e-3;
      const barStroke = isZero ? '#94A3B8' : isTension ? '#0284C7' : '#DC2626';
      const dashAttr = isZero ? ' stroke-dasharray="6 4"' : '';
      parts.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${barStroke}" stroke-width="${isZero ? '2.2' : '3.4'}"${dashAttr} stroke-linecap="round"/>`
      );
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const lbl = isZero
        ? '0'
        : `${nVal > 0 ? '+' : ''}${fmtNum(nVal, 1)}${isTension ? '(T)' : '(C)'}`;
      const pillW = Math.max(26, lbl.length * 6.8 + 8);
      const pillH = 16;
      axialLabelParts.push(
        `<g>` +
          `<rect x="${(mx - pillW / 2).toFixed(1)}" y="${(my - pillH / 2).toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH}" rx="4" fill="#FFFFFF" fill-opacity="0.93" stroke="${barStroke}" stroke-width="1"/>` +
          `<text x="${mx.toFixed(1)}" y="${(my + 3.8).toFixed(1)}" text-anchor="middle" font-family="Consolas, monospace" font-size="10.5" font-weight="700" fill="${isZero ? '#64748B' : barStroke}">${lbl}</text>` +
        `</g>`
      );
    } else if (mode === 'deformed') {
      parts.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#94A3B8" stroke-width="2" stroke-dasharray="6 4" stroke-linecap="round"/>`
      );
    } else {
      parts.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0F172A" stroke-width="${m.isRigid ? '5' : '3'}" stroke-linecap="round"/>`
      );
    }
    if (mode === 'structure') {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const barTxt = result.truss.applicable
        ? Math.abs(m.aRel - 1) > 1e-4
          ? `${m.memberId} (${fmtNum(m.aRel, 1)}A)`
          : m.memberId
        : `${m.memberId} (L=${fmtNum(m.length, 1)}m, ${
            m.isAxial
              ? `軸力桿 ${fmtNum(m.aRel, 1)}A`
              : m.isRigid
                ? 'EI=∞ 剛性'
                : `${fmtNum(m.iRel, 1)}I`
          })`;
      parts.push(
        `<text x="${mx.toFixed(1)}" y="${(my - 7).toFixed(1)}" text-anchor="middle" font-family="Consolas, monospace" font-size="${result.truss.applicable ? '10.5' : '11'}" font-weight="600" fill="#334155">${barTxt}</text>`
      );
    }
    // Member-end releases are collected and rendered after nodes so they sit flush against joints without being obscured
  }

  // Truss dimension lines in structure mode: panel spans below supports & truss height on far left
  if (mode === 'structure' && result.truss.applicable && nodes.length >= 2) {
    const tMinY = Math.min(...nodes.map((n) => n.y));
    const tMaxY = Math.max(...nodes.map((n) => n.y));
    const tMinX = Math.min(...nodes.map((n) => n.x));
    const tMaxX = Math.max(...nodes.map((n) => n.x));
    const tH = tMaxY - tMinY;

    const botNodes = nodes.filter((n) => Math.abs(n.y - tMinY) < 1e-3);
    const sortedXs = (botNodes.length >= 2 ? botNodes : nodes)
      .map((n) => n.x)
      .sort((a, b) => a - b);
    const spanXs: number[] = [];
    for (const xv of sortedXs) {
      if (spanXs.length === 0 || xv - spanXs[spanXs.length - 1] > 1e-3) spanXs.push(xv);
    }

    const botSvgY = toY(tMinY);
    const topSvgY = toY(tMaxY);
    const leftSvgX = toX(tMinX);
    const rightSvgX = toX(tMaxX);
    const dimY = botSvgY + 42;
    const dimX = leftSvgX - 42;

    if (spanXs.length >= 2) {
      parts.push(
        `<line x1="${toX(spanXs[0]).toFixed(1)}" y1="${dimY.toFixed(1)}" x2="${toX(spanXs[spanXs.length - 1]).toFixed(1)}" y2="${dimY.toFixed(1)}" stroke="#64748B" stroke-width="1.2"/>`
      );
      for (const xv of spanXs) {
        const sx = toX(xv);
        parts.push(
          `<line x1="${sx.toFixed(1)}" y1="${(botSvgY + 20).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(dimY + 5).toFixed(1)}" stroke="#94A3B8" stroke-width="0.9" stroke-dasharray="2 2"/>`,
          `<line x1="${(sx - 3.5).toFixed(1)}" y1="${(dimY + 3.5).toFixed(1)}" x2="${(sx + 3.5).toFixed(1)}" y2="${(dimY - 3.5).toFixed(1)}" stroke="#475569" stroke-width="1.4"/>`
        );
      }
      for (let i = 0; i < spanXs.length - 1; i++) {
        const sx1 = toX(spanXs[i]);
        const sx2 = toX(spanXs[i + 1]);
        parts.push(
          `<text x="${((sx1 + sx2) / 2).toFixed(1)}" y="${(dimY + 15).toFixed(1)}" text-anchor="middle" font-family="Consolas, monospace" font-size="11" font-weight="600" fill="#334155">${fmtNum(spanXs[i + 1] - spanXs[i], 2)} m</text>`
        );
      }
      if (spanXs.length >= 3) {
        parts.push(
          `<text x="${((leftSvgX + rightSvgX) / 2).toFixed(1)}" y="${(dimY + 29).toFixed(1)}" text-anchor="middle" font-family="Microsoft JhengHei, sans-serif" font-size="10.5" font-weight="700" fill="#475569">總跨度 ${fmtNum(tMaxX - tMinX, 2)} m</text>`
        );
      }
    }

    if (tH > 1e-3) {
      parts.push(
        `<line x1="${dimX.toFixed(1)}" y1="${topSvgY.toFixed(1)}" x2="${dimX.toFixed(1)}" y2="${botSvgY.toFixed(1)}" stroke="#64748B" stroke-width="1.2"/>`,
        `<line x1="${(dimX - 5).toFixed(1)}" y1="${topSvgY.toFixed(1)}" x2="${(leftSvgX - 18).toFixed(1)}" y2="${topSvgY.toFixed(1)}" stroke="#94A3B8" stroke-width="0.9" stroke-dasharray="2 2"/>`,
        `<line x1="${(dimX - 5).toFixed(1)}" y1="${botSvgY.toFixed(1)}" x2="${(leftSvgX - 18).toFixed(1)}" y2="${botSvgY.toFixed(1)}" stroke="#94A3B8" stroke-width="0.9" stroke-dasharray="2 2"/>`,
        `<line x1="${(dimX - 3.5).toFixed(1)}" y1="${(topSvgY + 3.5).toFixed(1)}" x2="${(dimX + 3.5).toFixed(1)}" y2="${(topSvgY - 3.5).toFixed(1)}" stroke="#475569" stroke-width="1.4"/>`,
        `<line x1="${(dimX - 3.5).toFixed(1)}" y1="${(botSvgY + 3.5).toFixed(1)}" x2="${(dimX + 3.5).toFixed(1)}" y2="${(botSvgY - 3.5).toFixed(1)}" stroke="#475569" stroke-width="1.4"/>`,
        `<text x="${(dimX - 8).toFixed(1)}" y="${((topSvgY + botSvgY) / 2 + 4).toFixed(1)}" text-anchor="end" font-family="Consolas, monospace" font-size="11" font-weight="700" fill="#334155">${fmtNum(tH, 2)} m</text>`
      );
    }
  }

  // Draw supports and nodes
  const nodeResultMap = new Map(result.nodes.map((nr) => [nr.nodeId, nr]));
  const xAvgSvg =
    nodes.length > 0 ? toX(nodes.reduce((acc, nd) => acc + nd.x, 0) / nodes.length) : W / 2;
  for (const n of nodes) {
    const x = toX(n.x);
    const y = toY(n.y);
    const supSvg = renderFrameSupportSvgString(n.support, x, y, xAvgSvg, false, 1.25);
    if (supSvg) parts.push(supSvg);
    const centered = nodeCenteredJoint.get(n.id);
    if (centered) {
      parts.push(
        renderInternalJointSvg(centered.kind, x, y, centered.angleDeg),
        `<text x="${(x - 10).toFixed(1)}" y="${(y - 10).toFixed(1)}" text-anchor="end" font-family="Microsoft JhengHei, sans-serif" font-size="12" font-weight="700" fill="#0F172A">${n.id}</text>`
      );
    } else {
      parts.push(
        `<text x="${(x + 10).toFixed(1)}" y="${(y - 8).toFixed(1)}" font-family="Microsoft JhengHei, sans-serif" font-size="12" font-weight="700" fill="#0F172A">${n.id}</text>`
      );
    }

    // Draw support reaction arrows & values in axial mode
    if (mode === 'axial' && n.support !== 'free') {
      const nr = nodeResultMap.get(n.id);
      if (nr) {
        const rx = cleanZero(nr.rx, 1e-3);
        const ry = cleanZero(nr.ry, 1e-3);
        if (Math.abs(ry) > 1e-3) {
          const arrowLen = 36;
          // Positive Ry points upward (from below support toward node)
          const yStart = ry > 0 ? y + 18 + arrowLen : y - 10 - arrowLen;
          const yEnd = ry > 0 ? y + 18 : y - 10;
          parts.push(
            `<line x1="${x.toFixed(1)}" y1="${yStart.toFixed(1)}" x2="${x.toFixed(1)}" y2="${yEnd.toFixed(1)}" stroke="#059669" stroke-width="2.4" marker-end="url(#word-react-arrow)"/>`,
            `<text x="${x.toFixed(1)}" y="${(ry > 0 ? yStart + 14 : yStart - 6).toFixed(1)}" text-anchor="middle" font-family="Consolas, monospace" font-size="11" font-weight="700" fill="#047857">Ry=${fmtNum(Math.abs(ry), 2)}${ry > 0 ? '↑' : '↓'}</text>`
          );
        }
        if (Math.abs(rx) > 1e-3) {
          const arrowLen = 36;
          const xStart = rx > 0 ? x - 14 - arrowLen : x + 14 + arrowLen;
          const xEnd = rx > 0 ? x - 14 : x + 14;
          parts.push(
            `<line x1="${xStart.toFixed(1)}" y1="${y.toFixed(1)}" x2="${xEnd.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#059669" stroke-width="2.4" marker-end="url(#word-react-arrow)"/>`,
            `<text x="${(rx > 0 ? xStart - 4 : xStart + 4).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${rx > 0 ? 'end' : 'start'}" font-family="Consolas, monospace" font-size="11" font-weight="700" fill="#047857">Rx=${fmtNum(Math.abs(rx), 2)}${rx > 0 ? '→' : '←'}</text>`
          );
        }
      }
    }
  }

  // Render axial force pill labels above bars & nodes so they are always legible
  if (axialLabelParts.length > 0) {
    parts.push(...axialLabelParts);
  }

  // Draw flush member-end releases for non-centered nodes
  const getWordFlushOffsetPx = (rel: MemberEndRelease): number => {
    if (rel === 'hinge') return 6.0;
    if (rel === 'semi_rigid') return 17.5;
    if (rel === 'slide_shear') return 7.5;
    if (rel === 'slide_axial') return 8.2;
    if (rel === 'roller') return 10.8;
    return 0;
  };
  for (const m of members) {
    const ni = nodeMap.get(m.startNodeId);
    const nj = nodeMap.get(m.endNodeId);
    if (!ni || !nj) continue;
    const x1 = toX(ni.x);
    const y1 = toY(ni.y);
    const x2 = toX(nj.x);
    const y2 = toY(nj.y);
    const segLenPx = Math.hypot(x2 - x1, y2 - y1);
    const angleDeg = (m.angleRad * 180) / Math.PI;
    if (m.releaseStart !== 'rigid' && !nodeCenteredJoint.has(m.startNodeId)) {
      const offFrac = segLenPx > 1e-3 ? Math.min(0.25, getWordFlushOffsetPx(m.releaseStart) / segLenPx) : 0.05;
      parts.push(
        renderInternalJointSvg(
          m.releaseStart,
          x1 + (x2 - x1) * offFrac,
          y1 + (y2 - y1) * offFrac,
          angleDeg
        )
      );
    }
    if (m.releaseEnd !== 'rigid' && !nodeCenteredJoint.has(m.endNodeId)) {
      const offFrac = segLenPx > 1e-3 ? Math.min(0.25, getWordFlushOffsetPx(m.releaseEnd) / segLenPx) : 0.05;
      parts.push(
        renderInternalJointSvg(
          m.releaseEnd,
          x2 - (x2 - x1) * offFrac,
          y2 - (y2 - y1) * offFrac,
          angleDeg
        )
      );
    }
  }

  // Draw all external nodal & member loads on the original structure diagram
  if (mode === 'structure') {
    parts.push(
      renderExternalLoadsSvgString(
        result.model,
        toX,
        toY,
        W,
        H,
        'word-struct',
        Boolean(result.truss?.applicable),
        false
      )
    );
  }

  parts.push('</svg>');
  return parts.join('');
}

function renderExternalLoadsSvgString(
  model: FrameAnalysisResult['model'],
  toX: (x: number) => number,
  toY: (y: number) => number,
  viewW: number,
  viewH: number,
  uid: string,
  isPureTruss: boolean,
  compact: boolean
): string {
  if (model.nodalLoads.length === 0 && model.memberLoads.length === 0) return '';
  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));
  const memberMap = new Map(model.members.map((m) => [m.id, m]));
  const loadColor = '#D97706';
  const pointColor = '#EA580C';
  const fontSize = compact ? 8.8 : 11;
  const clampX = (x: number) => Math.max(24, Math.min(viewW - 24, x));
  const clampY = (y: number) => Math.max(14, Math.min(viewH - 6, y));

  let maxDistW = 0;
  for (const ld of model.memberLoads) {
    if (ld.type === 'udl') maxDistW = Math.max(maxDistW, Math.abs(ld.w));
    else if (ld.type === 'linear') maxDistW = Math.max(maxDistW, Math.abs(ld.w), Math.abs(ld.w2 ?? 0));
  }
  if (maxDistW < 1e-6) maxDistW = 1;

  const maxDistLen = compact ? 22 : 34;
  const minUdlLen = compact ? 8 : 10;
  const pointLen = compact ? 26 : 38;
  const nodalLen = compact ? 26 : 38;

  const out: string[] = [
    `<defs>`,
    `<marker id="${uid}-ld" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="${loadColor}"/></marker>`,
    `<marker id="${uid}-pt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="${pointColor}"/></marker>`,
    `</defs>`,
  ];

  const haloStyle = 'paint-order="stroke" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"';

  for (const ld of model.memberLoads) {
    const mem = memberMap.get(ld.memberId);
    if (!mem) continue;
    const ni = nodeMap.get(mem.startNodeId);
    const nj = nodeMap.get(mem.endNodeId);
    if (!ni || !nj) continue;
    const L = Math.hypot(nj.x - ni.x, nj.y - ni.y);
    if (L < 1e-6) continue;
    const cos = (nj.x - ni.x) / L;
    const sin = (nj.y - ni.y) / L;
    const x1 = toX(ni.x);
    const y1 = toY(ni.y);
    const x2 = toX(nj.x);
    const y2 = toY(nj.y);

    if (ld.type === 'udl' || ld.type === 'linear') {
      const w1 = ld.w;
      const w2 = ld.type === 'linear' ? (ld.w2 ?? 0) : ld.w;
      if (Math.abs(w1) < 1e-6 && Math.abs(w2) < 1e-6) continue;
      const iv = getUdlInterval(ld, L);
      if (iv.b - iv.a <= 1e-6) continue;
      const tStart = iv.a / L;
      const tEnd = iv.b / L;
      const nArrows = Math.max(2, Math.round((compact ? 5 : 7) * Math.max(0.3, tEnd - tStart)));

      let dirSvgX = 0;
      let dirSvgY = 1;
      if (ld.direction === 'global_x' || ld.direction === 'global_x_proj') {
        dirSvgX = 1;
        dirSvgY = 0;
      } else if (ld.direction === 'local_perp') {
        dirSvgX = sin;
        dirSvgY = cos;
      }
      const isInclined = Math.abs(cos) > 1e-4 && Math.abs(sin) > 1e-4;
      const isYProj = ld.direction === 'global_y_proj' && isInclined;
      const isXProj = ld.direction === 'global_x_proj' && isInclined;
      const sxA = x1 + (x2 - x1) * tStart;
      const syA = y1 + (y2 - y1) * tStart;
      const sxB = x1 + (x2 - x1) * tEnd;
      const syB = y1 + (y2 - y1) * tEnd;
      const topY = Math.min(syA, syB);
      const botY = Math.max(syA, syB);
      const leftX = Math.min(sxA, sxB);
      const rightX = Math.max(sxA, sxB);

      const tailPts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= nArrows; i++) {
        const frac = i / nArrows;
        const t = tStart + (tEnd - tStart) * frac;
        const wVal = w1 + (w2 - w1) * frac;
        const px = x1 + (x2 - x1) * t;
        const py = y1 + (y2 - y1) * t;
        const rawLen = (Math.abs(wVal) / maxDistW) * maxDistLen;
        const effLen =
          ld.type === 'udl'
            ? Math.max(rawLen, minUdlLen)
            : Math.abs(wVal) > 1e-6
              ? rawLen
              : 0;
        const sign = wVal >= 0 ? 1 : -1;
        let tx = px - dirSvgX * sign * effLen;
        let ty = py - dirSvgY * sign * effLen;
        if (isYProj) {
          tx = px;
          ty = sign >= 0 ? topY - Math.max(effLen, 8) : botY + Math.max(effLen, 8);
        } else if (isXProj) {
          tx = sign >= 0 ? leftX - Math.max(effLen, 8) : rightX + Math.max(effLen, 8);
          ty = py;
        }
        tailPts.push({ x: tx, y: ty });
        if (Math.abs(wVal) > 1e-6 && (effLen >= 4 || isYProj || isXProj)) {
          out.push(
            `<line x1="${tx.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(px - dirSvgX * sign * 2.5).toFixed(1)}" y2="${(py - dirSvgY * sign * 2.5).toFixed(1)}" stroke="${loadColor}" stroke-width="1.35" marker-end="url(#${uid}-ld)"/>`
          );
        }
      }
      out.push(
        `<polyline points="${tailPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${loadColor}" stroke-width="1.4"/>`
      );
      const midPt = tailPts[Math.floor(nArrows / 2)];
      const midSign = w1 + w2 >= 0 ? 1 : -1;
      const projSuffix =
        ld.direction === 'global_y_proj' || ld.direction === 'global_x_proj' ? '(投影)' : '';
      const rangeSuffix = iv.isPartial ? `[${fmtNum(iv.a, 1)}~${fmtNum(iv.b, 1)}m]` : '';
      const labelTxt =
        ld.type === 'udl'
          ? `${getLoadDisplayLabel(w1, ld.wExpr, `${fUnit}/m`)}${projSuffix}${rangeSuffix}`
          : `${getLoadDisplayLabel(w1, ld.wExpr, `${fUnit}/m`)}→${getLoadDisplayLabel(w2, ld.w2Expr, `${fUnit}/m`)}${projSuffix}${rangeSuffix}`;
      out.push(
        `<text x="${clampX(midPt.x - dirSvgX * midSign * 8).toFixed(1)}" y="${clampY(midPt.y - dirSvgY * midSign * 7 + (dirSvgY * midSign < 0 ? 5 : 0)).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="700" fill="${loadColor}" ${haloStyle}>${escapeXml(labelTxt)}</text>`
      );
    } else if (ld.type === 'point') {
      if (Math.abs(ld.w) < 1e-6) continue;
      const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
      const t = a / L;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      const sign = ld.w >= 0 ? 1 : -1;
      let dirSvgX = 0;
      let dirSvgY = 1;
      if (ld.direction === 'global_x' || ld.direction === 'global_x_proj') {
        dirSvgX = 1;
        dirSvgY = 0;
      } else if (ld.direction === 'local_perp') {
        dirSvgX = sin;
        dirSvgY = cos;
      }
      const tx = px - dirSvgX * sign * pointLen;
      const ty = py - dirSvgY * sign * pointLen;
      out.push(
        `<line x1="${tx.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(px - dirSvgX * sign * 2.5).toFixed(1)}" y2="${(py - dirSvgY * sign * 2.5).toFixed(1)}" stroke="${pointColor}" stroke-width="2.1" marker-end="url(#${uid}-pt)"/>`,
        `<text x="${clampX(tx - dirSvgX * sign * 8).toFixed(1)}" y="${clampY(ty - dirSvgY * sign * 7 + (dirSvgY * sign < 0 ? 5 : 0)).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="800" fill="${pointColor}" ${haloStyle}>${escapeXml(getLoadDisplayLabel(ld.w, ld.wExpr, fUnit, true))}</text>`
      );
    } else if (ld.type === 'uniform_moment') {
      if (Math.abs(ld.w) < 1e-6) continue;
      const iv = getUdlInterval(ld, L);
      if (iv.b - iv.a <= 1e-6) continue;
      const tStart = iv.a / L;
      const tEnd = iv.b / L;
      const sxA = x1 + (x2 - x1) * tStart;
      const syA = y1 + (y2 - y1) * tStart;
      const sxB = x1 + (x2 - x1) * tEnd;
      const syB = y1 + (y2 - y1) * tEnd;
      const segPx = Math.hypot(sxB - sxA, syB - syA);
      const nArcs = Math.max(2, Math.min(12, Math.round(segPx / 18)));
      const isCW = ld.w >= 0;
      const r = compact ? 6.5 : 8;
      out.push(
        `<line x1="${sxA.toFixed(1)}" y1="${(syA - 10).toFixed(1)}" x2="${sxB.toFixed(1)}" y2="${(syB - 10).toFixed(1)}" stroke="${loadColor}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 2"/>`
      );
      for (let i = 0; i < nArcs; i++) {
        const frac = (i + 0.5) / nArcs;
        const ax = sxA + (sxB - sxA) * frac;
        const ay = syA + (syB - syA) * frac;
        const d = isCW
          ? `M ${(ax - r * 0.8).toFixed(1)} ${(ay - r * 0.55).toFixed(1)} A ${r} ${r} 0 1 1 ${(ax + r * 0.45).toFixed(1)} ${(ay + r * 0.85).toFixed(1)}`
          : `M ${(ax + r * 0.8).toFixed(1)} ${(ay - r * 0.55).toFixed(1)} A ${r} ${r} 0 1 0 ${(ax - r * 0.45).toFixed(1)} ${(ay + r * 0.85).toFixed(1)}`;
        out.push(`<path d="${d}" fill="none" stroke="${loadColor}" stroke-width="1.4" marker-end="url(#${uid}-ld)"/>`);
      }
      out.push(
        `<text x="${clampX(0.5 * (sxA + sxB)).toFixed(1)}" y="${clampY(0.5 * (syA + syB) - 13).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="700" fill="${loadColor}" ${haloStyle}>${escapeXml(`${getLoadDisplayLabel(ld.w, ld.wExpr, `${mUnit}/m`, true)} ${isCW ? '↻' : '↺'}`)}</text>`
      );
    } else {
      if (Math.abs(ld.w) < 1e-6) continue;
      const a = Math.max(0, Math.min(L, ld.a ?? L / 2));
      const t = a / L;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      const isCW = ld.w >= 0;
      const r = compact ? 10 : 12;
      const d = isCW
        ? `M ${(px - r * 0.82).toFixed(1)} ${(py - r * 0.56).toFixed(1)} A ${r} ${r} 0 1 1 ${(px + r * 0.42).toFixed(1)} ${(py + r * 0.91).toFixed(1)}`
        : `M ${(px + r * 0.82).toFixed(1)} ${(py - r * 0.56).toFixed(1)} A ${r} ${r} 0 1 0 ${(px - r * 0.42).toFixed(1)} ${(py + r * 0.91).toFixed(1)}`;
      out.push(
        `<path d="${d}" fill="none" stroke="${loadColor}" stroke-width="1.9" marker-end="url(#${uid}-ld)"/>`,
        `<text x="${clampX(px).toFixed(1)}" y="${clampY(py - r - 5).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="700" fill="${loadColor}" ${haloStyle}>${escapeXml(`${getLoadDisplayLabel(ld.w, ld.wExpr, mUnit, true)} ${isCW ? '↻' : '↺'}`)}</text>`
      );
    }
  }

  for (const nl of model.nodalLoads) {
    const nd = nodeMap.get(nl.nodeId);
    if (!nd) continue;
    const sx = toX(nd.x);
    const sy = toY(nd.y);

    let sumDx = 0;
    let sumDy = 0;
    if (isPureTruss) {
      for (const m of model.members) {
        if (m.startNodeId !== nd.id && m.endNodeId !== nd.id) continue;
        const other = nodeMap.get(m.startNodeId === nd.id ? m.endNodeId : m.startNodeId);
        if (!other) continue;
        const dL = Math.hypot(other.x - nd.x, other.y - nd.y) || 1;
        sumDx += (other.x - nd.x) / dL;
        sumDy += (other.y - nd.y) / dL;
      }
    }

    if (Math.abs(nl.fx) > 1e-6) {
      let fx1 = sx - Math.sign(nl.fx) * nodalLen;
      let fx2 = sx - Math.sign(nl.fx) * 6;
      let fxLabelX = sx - Math.sign(nl.fx) * (nodalLen + 4);
      let fxAnchor = nl.fx > 0 ? 'end' : 'start';
      if (isPureTruss) {
        const openSideX = sumDx > 0.1 ? -1 : sumDx < -0.1 ? 1 : -Math.sign(nl.fx);
        if (openSideX < 0) {
          fx1 = nl.fx > 0 ? sx - nodalLen : sx - 6;
          fx2 = nl.fx > 0 ? sx - 6 : sx - nodalLen;
          fxLabelX = sx - nodalLen - 4;
          fxAnchor = 'end';
        } else {
          fx1 = nl.fx > 0 ? sx + 6 : sx + nodalLen;
          fx2 = nl.fx > 0 ? sx + nodalLen : sx + 6;
          fxLabelX = sx + nodalLen + 4;
          fxAnchor = 'start';
        }
      }
      out.push(
        `<line x1="${fx1.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${fx2.toFixed(1)}" y2="${sy.toFixed(1)}" stroke="${loadColor}" stroke-width="2.1" marker-end="url(#${uid}-ld)"/>`,
        `<text x="${clampX(fxLabelX).toFixed(1)}" y="${clampY(sy - 5).toFixed(1)}" text-anchor="${fxAnchor}" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="800" fill="${loadColor}" ${haloStyle}>${escapeXml(getLoadDisplayLabel(nl.fx, nl.fxExpr, fUnit, true))}</text>`
      );
    }
    if (Math.abs(nl.fy) > 1e-6) {
      let fy1 = sy + Math.sign(nl.fy) * nodalLen;
      let fy2 = sy + Math.sign(nl.fy) * 6;
      let fyLabelY = sy + Math.sign(nl.fy) * (nodalLen + 8) + (nl.fy < 0 ? 0 : 4);
      if (isPureTruss) {
        const openSideSvgY = sumDy > 0.1 ? 1 : sumDy < -0.1 ? -1 : Math.sign(nl.fy);
        if (openSideSvgY > 0) {
          fy1 = nl.fy < 0 ? sy + 6 : sy + nodalLen;
          fy2 = nl.fy < 0 ? sy + nodalLen : sy + 6;
          fyLabelY = sy + nodalLen + 11;
        } else {
          fy1 = nl.fy < 0 ? sy - nodalLen : sy - 6;
          fy2 = nl.fy < 0 ? sy - 6 : sy - nodalLen;
          fyLabelY = sy - nodalLen - 5;
        }
      }
      out.push(
        `<line x1="${sx.toFixed(1)}" y1="${fy1.toFixed(1)}" x2="${sx.toFixed(1)}" y2="${fy2.toFixed(1)}" stroke="${loadColor}" stroke-width="2.1" marker-end="url(#${uid}-ld)"/>`,
        `<text x="${clampX(sx).toFixed(1)}" y="${clampY(fyLabelY).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="800" fill="${loadColor}" ${haloStyle}>${escapeXml(getLoadDisplayLabel(nl.fy, nl.fyExpr, fUnit, true))}</text>`
      );
    }
    if (Math.abs(nl.mz) > 1e-6) {
      const mzCW = nl.mz >= 0;
      const rM = compact ? 11 : 13;
      const mzPath = mzCW
        ? `M ${(sx - rM * 0.82).toFixed(1)} ${(sy - rM * 0.56).toFixed(1)} A ${rM} ${rM} 0 1 1 ${(sx + rM * 0.42).toFixed(1)} ${(sy + rM * 0.91).toFixed(1)}`
        : `M ${(sx + rM * 0.82).toFixed(1)} ${(sy - rM * 0.56).toFixed(1)} A ${rM} ${rM} 0 1 0 ${(sx - rM * 0.42).toFixed(1)} ${(sy + rM * 0.91).toFixed(1)}`;
      out.push(
        `<path d="${mzPath}" fill="none" stroke="${loadColor}" stroke-width="2" marker-end="url(#${uid}-ld)"/>`,
        `<text x="${clampX(sx + rM + 4).toFixed(1)}" y="${clampY(sy - rM).toFixed(1)}" text-anchor="start" font-family="Consolas,monospace" font-size="${fontSize}" font-weight="800" fill="${loadColor}" ${haloStyle}>${escapeXml(`${getLoadDisplayLabel(nl.mz, nl.mzExpr, mUnit, true)} ${mzCW ? '↻' : '↺'}`)}</text>`
      );
    }
  }

  return out.join('');
}

async function svgStringToPngBytes(
  svgString: string,
  pixelWidth = 820,
  pixelHeight = 440
): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = (err) => reject(err);
        el.src = url;
      });
      const scale = 3; // 3x HiDPI (~300 DPI print crispness for Word & PDF)
      const canvas = document.createElement('canvas');
      canvas.width = pixelWidth * scale;
      canvas.height = pixelHeight * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!pngBlob) return null;
      const buf = await pngBlob.arrayBuffer();
      return new Uint8Array(buf);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

async function buildDiagramAssets(result: FrameAnalysisResult): Promise<DiagramImageAsset[]> {
  const hasSignificantAxial = result.members.some((m) =>
    m.samples.some((s) => Math.abs(s.N) > 1e-3)
  );
  const hasDeformation = result.nodes.some((n) => Math.hypot(n.ux, n.uy) > 1e-9);
  const configs: Array<{
    mode: 'structure' | 'moment' | 'shear' | 'axial' | 'deformed';
    title: string;
  }> = result.truss.applicable
    ? [
        { mode: 'structure', title: '2.1 桁架幾何、支承與外載重簡圖' },
        { mode: 'axial', title: '2.2 桁架軸力圖（AFD）與支承反力標註' },
        ...(hasDeformation
          ? [{ mode: 'deformed' as const, title: '2.3 桁架彈性變形曲線圖' }]
          : []),
      ]
    : [
        { mode: 'structure', title: '2.1 結構幾何、支承與外載重簡圖' },
        { mode: 'moment', title: '2.2 彎矩圖（BMD，繪於受壓側）' },
        { mode: 'shear', title: '2.3 剪力圖（SFD）' },
        ...(hasSignificantAxial
          ? [{ mode: 'axial' as const, title: '2.4 軸力圖（AFD）與支承反力標註' }]
          : []),
        ...(hasDeformation
          ? [
              {
                mode: 'deformed' as const,
                title: hasSignificantAxial ? '2.5 結構彈性變形曲線圖' : '2.4 結構彈性變形曲線圖',
              },
            ]
          : []),
      ];
  const assets: DiagramImageAsset[] = [];
  for (const cfg of configs) {
    const svg = buildStandaloneDiagramSvg(result, cfg.mode);
    const data = await svgStringToPngBytes(svg, 820, 440);
    if (data && data.length > 0) {
      assets.push({
        title: cfg.title,
        data,
        width: 540,
        height: 290,
      });
    }
  }
  return assets;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function evalPolyCoeffsWord(coeffs: number[], x: number): number {
  let val = 0;
  let xp = 1;
  for (let k = 0; k < coeffs.length; k++) {
    val += coeffs[k] * xp;
    xp *= x;
  }
  return val;
}

function samplePolySegmentsWord(
  segs: PolySegment[],
  length: number
): Array<{ x: number; val: number }> {
  if (!segs || segs.length === 0) {
    return [
      { x: 0, val: 0 },
      { x: length, val: 0 },
    ];
  }
  const majorSegs = segs.filter((s) => s.x1 - s.x0 > 1e-4);
  const activeSegs = majorSegs.length > 0 ? majorSegs : segs;
  const pts: Array<{ x: number; val: number }> = [];
  for (const seg of activeSegs) {
    const plotX0 = seg.x0 < 1e-4 ? 0 : seg.x0;
    const plotX1 = length - seg.x1 < 1e-4 ? length : seg.x1;
    const steps = Math.max(2, Math.ceil(((seg.x1 - seg.x0) / Math.max(length, 1e-6)) * 24));
    for (let k = 0; k <= steps; k++) {
      const ratio = k / steps;
      const xEval = seg.x0 + (seg.x1 - seg.x0) * ratio;
      const xPlot = plotX0 + (plotX1 - plotX0) * ratio;
      pts.push({ x: xPlot, val: evalPolyCoeffsWord(seg.coeffs, xEval) });
    }
  }
  return pts;
}

function buildJointFbdSvgString(
  step: FrameAnalysisResult['truss']['joints']['steps'][number],
  fUnit: string
): string {
  const W = 240;
  const H = 180;
  const cx = W / 2;
  const cy = H / 2;
  const barLen = 54;
  const extLen = 40;
  const p: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<defs>`,
    `<marker id="unk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#2563EB"/></marker>`,
    `<marker id="ten" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7"/></marker>`,
    `<marker id="cmp" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#E11D48"/></marker>`,
    `<marker id="knw" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B"/></marker>`,
    `<marker id="ext" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706"/></marker>`,
    `<marker id="rxn" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#059669"/></marker>`,
    `</defs>`,
    `<line x1="14" y1="${cy}" x2="${W - 14}" y2="${cy}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>`,
    `<line x1="${cx}" y1="14" x2="${cx}" y2="${H - 14}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3"/>`,
  ];

  for (const b of step.bars) {
    const ex = cx + b.ux * barLen;
    const ey = cy - b.uy * barLen;
    const lx = Math.max(24, Math.min(W - 24, cx + b.ux * (barLen + 17)));
    const ly = Math.max(14, Math.min(H - 8, cy - b.uy * (barLen + 15) + 3));
    const isComp = b.known && b.force < -1e-5;
    const isTens = b.known && b.force > 1e-5;
    const color = !b.known ? '#2563EB' : isComp ? '#E11D48' : isTens ? '#0284C7' : '#64748B';
    const mk = !b.known ? 'unk' : isComp ? 'cmp' : isTens ? 'ten' : 'knw';
    const x1 = isComp ? ex : cx + b.ux * 5;
    const y1 = isComp ? ey : cy - b.uy * 5;
    const x2 = isComp ? cx + b.ux * 7 : ex;
    const y2 = isComp ? cy - b.uy * 7 : ey;
    const label = b.known
      ? `${b.memberId}:${b.force > 1e-5 ? '+' : ''}${fmtNum(b.force, 1)}`
      : `${b.memberId}(?)`;
    p.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${b.known ? 2 : 2.5}" marker-end="url(#${mk})"/>`,
      `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9.5" font-weight="700" fill="${color}">${escapeXml(label)}</text>`
    );
  }

  if (Math.abs(step.externalFx) > 1e-5) {
    const s = step.externalFx > 0 ? 1 : -1;
    p.push(
      `<line x1="${cx - s * extLen}" y1="${cy}" x2="${cx - s * 6}" y2="${cy}" stroke="#D97706" stroke-width="2.2" marker-end="url(#ext)"/>`,
      `<text x="${cx - s * (extLen + 4)}" y="${cy - 6}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="#B45309">${escapeXml(fmtNum(Math.abs(step.externalFx), 1) + fUnit)}</text>`
    );
  }
  if (Math.abs(step.externalFy) > 1e-5) {
    const s = step.externalFy > 0 ? 1 : -1;
    p.push(
      `<line x1="${cx}" y1="${cy + s * extLen}" x2="${cx}" y2="${cy + s * 6}" stroke="#D97706" stroke-width="2.2" marker-end="url(#ext)"/>`,
      `<text x="${cx + 16}" y="${cy + s * (extLen - 4)}" text-anchor="start" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="#B45309">${escapeXml(fmtNum(Math.abs(step.externalFy), 1) + fUnit)}</text>`
    );
  }
  if (Math.abs(step.reactionFx) > 1e-5) {
    const s = step.reactionFx > 0 ? 1 : -1;
    p.push(
      `<line x1="${cx - s * extLen}" y1="${cy + 9}" x2="${cx - s * 6}" y2="${cy + 9}" stroke="#059669" stroke-width="2.2" marker-end="url(#rxn)"/>`,
      `<text x="${cx - s * (extLen - 2)}" y="${cy + 21}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="#047857">${escapeXml('Rx=' + fmtNum(step.reactionFx, 1))}</text>`
    );
  }
  if (Math.abs(step.reactionFy) > 1e-5) {
    const s = step.reactionFy > 0 ? 1 : -1;
    p.push(
      `<line x1="${cx}" y1="${cy + s * extLen}" x2="${cx}" y2="${cy + s * 6}" stroke="#059669" stroke-width="2.2" marker-end="url(#rxn)"/>`,
      `<text x="${cx - 6}" y="${cy + s * (extLen - 2)}" text-anchor="end" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="#047857">${escapeXml('Ry=' + fmtNum(step.reactionFy, 1))}</text>`
    );
  }

  p.push(
    `<circle cx="${cx}" cy="${cy}" r="6" fill="#FFFFFF" stroke="#0F172A" stroke-width="2"/>`,
    `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-family="Consolas,monospace" font-size="8.5" font-weight="800" fill="#0F172A">${escapeXml(step.nodeId)}</text>`,
    `</svg>`
  );
  return p.join('');
}

function buildTrussSectionSvgString(
  result: FrameAnalysisResult,
  cut: FrameAnalysisResult['truss']['sections']['cuts'][number]
): string {
  const nodes = result.nodes;
  const members = result.members;
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);
  const W = 540;
  const H = 228;
  const padX = 64;
  const padTop = 42;
  const padBot = 50;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
  const toX = (x: number) => offX + (x - minX) * scale;
  const toY = (y: number) => offY + (maxY - y) * scale;
  const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
  const cyAvg = toY(ys.reduce((a, b) => a + b, 0) / nodes.length);
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const hlSet = new Set(cut.cutMemberIds);
  const fbdSet = new Set(cut.fbdNodeIds);

  const p: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<defs><marker id="tsec-ld" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706"/></marker></defs>`,
  ];
  for (const m of members) {
    const n1 = nodeMap.get(m.startNodeId);
    const n2 = nodeMap.get(m.endNodeId);
    if (!n1 || !n2) continue;
    const isHl = hlSet.has(m.memberId);
    const inFbd = fbdSet.has(m.startNodeId) && fbdSet.has(m.endNodeId);
    const x1 = toX(n1.x);
    const y1 = toY(n1.y);
    const x2 = toX(n2.x);
    const y2 = toY(n2.y);
    p.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${isHl ? '#D97706' : '#475569'}" stroke-width="${isHl ? 3.2 : 1.8}" opacity="${isHl ? 1 : inFbd ? 0.8 : 0.2}"/>`
    );
    if (isHl) {
      p.push(
        `<text x="${((x1 + x2) / 2).toFixed(1)}" y="${((y1 + y2) / 2 - 6).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="10" font-weight="800" fill="#B45309">${escapeXml(m.memberId)}</text>`
      );
    }
  }
  if (cut.cutPath && cut.cutPath.length >= 2) {
    const pts = cut.cutPath
      .map((pt) => `${toX(pt.x).toFixed(1)},${toY(pt.y).toFixed(1)}`)
      .join(' ');
    p.push(
      `<polyline points="${pts}" fill="none" stroke="#DC2626" stroke-width="2.2" stroke-dasharray="6 4"/>`
    );
  } else {
    const cxCut = toX(cut.xCut);
    p.push(
      `<line x1="${cxCut.toFixed(1)}" y1="10" x2="${cxCut.toFixed(1)}" y2="${H - 10}" stroke="#DC2626" stroke-width="2.2" stroke-dasharray="6 4"/>`
    );
  }
  for (const nl of result.model.nodalLoads) {
    const nd = nodeMap.get(nl.nodeId);
    if (!nd) continue;
    const cx = toX(nd.x);
    const cy = toY(nd.y);
    const op = fbdSet.has(nl.nodeId) ? 1 : 0.22;
    if (Math.abs(nl.fx) > 1e-5) {
      const onRight = cx >= cxAvg;
      const fxRight = nl.fx > 0;
      const arrowLen = 28;
      const x1 = onRight ? (fxRight ? cx + 6 : cx + arrowLen + 6) : (fxRight ? cx - arrowLen - 6 : cx - 6);
      const x2 = onRight ? (fxRight ? cx + arrowLen + 6 : cx + 6) : (fxRight ? cx - 6 : cx - arrowLen - 6);
      const lx = Math.max(22, Math.min(W - 22, onRight ? cx + arrowLen + 9 : cx - arrowLen - 9));
      p.push(
        `<g opacity="${op}"><line x1="${x1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#D97706" stroke-width="2.1" marker-end="url(#tsec-ld)"/>`,
        `<text x="${lx.toFixed(1)}" y="${(cy - 4).toFixed(1)}" text-anchor="${onRight ? 'start' : 'end'}" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="#B45309">${escapeXml(getLoadDisplayLabel(nl.fx, nl.fxExpr, fUnit, true))}</text></g>`
      );
    }
    if (Math.abs(nl.fy) > 1e-5) {
      const isTop = cy <= cyAvg;
      const fyDown = nl.fy < 0;
      const arrowLen = 26;
      const y1 = isTop ? (fyDown ? cy - arrowLen - 6 : cy - 6) : (fyDown ? cy + 6 : cy + arrowLen + 6);
      const y2 = isTop ? (fyDown ? cy - 6 : cy - arrowLen - 6) : (fyDown ? cy + arrowLen + 6 : cy + 6);
      const ly = Math.max(12, Math.min(H - 6, isTop ? Math.min(y1, y2) - 4 : Math.max(y1, y2) + 11));
      p.push(
        `<g opacity="${op}"><line x1="${cx.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#D97706" stroke-width="2.1" marker-end="url(#tsec-ld)"/>`,
        `<text x="${Math.max(22, Math.min(W - 22, cx)).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="#B45309">${escapeXml(getLoadDisplayLabel(nl.fy, nl.fyExpr, fUnit, true))}</text></g>`
      );
    }
  }
  for (const n of nodes) {
    const cx = toX(n.x);
    const cy = toY(n.y);
    const inFbd = fbdSet.has(n.nodeId);
    const supSvg = renderTrussSupportSvgString(n.support, cx, cy, cxAvg, false);
    if (supSvg) {
      p.push(`<g opacity="${inFbd ? 1 : 0.25}">${supSvg}</g>`);
    }
    p.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" fill="#FFFFFF" stroke="#334155" stroke-width="1.5" opacity="${inFbd ? 1 : 0.25}"/>`,
      `<text x="${(cx - 6).toFixed(1)}" y="${(cy - 6).toFixed(1)}" text-anchor="end" font-family="Consolas,monospace" font-size="9.5" font-weight="700" fill="#1E293B" opacity="${inFbd ? 1 : 0.3}">${escapeXml(n.nodeId)}</text>`
    );
  }
  p.push(`</svg>`);
  return p.join('');
}

function resolvePrimaryFrameSupportWord(
  origSupport: SupportType,
  nodeId: string,
  redundants?: RedundantSpec[]
): { support: SupportType; transformed: boolean } {
  if (!redundants || redundants.length === 0) {
    return { support: origSupport, transformed: false };
  }
  const [origRx, origRy, origMz] = getSupportRestraints(origSupport);
  let rx = origRx;
  let ry = origRy;
  let mz = origMz;
  for (const r of redundants) {
    if (r.targetId !== nodeId) continue;
    if (r.kind === 'support_rx') rx = false;
    else if (r.kind === 'support_ry') ry = false;
    else if (r.kind === 'support_mz') mz = false;
  }
  let next: SupportType = 'free';
  if (rx && ry && mz) next = origSupport === 'fixed_y' ? 'fixed_y' : 'fixed';
  else if (rx && ry && !mz) next = 'pin';
  else if (!rx && ry && !mz) next = 'roller_x';
  else if (rx && !ry && !mz) next = 'roller_y';
  else if (!rx && ry && mz) next = 'guided_x';
  else if (rx && !ry && mz) next = 'guided_y';
  else next = 'free';
  return { support: next, transformed: next !== origSupport };
}

function renderFrameSupportSvgString(
  support: SupportType,
  cx: number,
  cy: number,
  cxAvg: number,
  transformed = false,
  scale = 1
): string {
  if (support === 'free') return '';
  const stroke = transformed ? '#0369A1' : '#334155';
  const fill = transformed ? '#E0F2FE' : '#E2E8F0';
  const side = cx >= cxAvg ? 1 : -1;
  const s = scale;
  const out: string[] = [];

  if (support === 'fixed') {
    const gy = cy + 2 * s;
    out.push(
      `<line x1="${(cx - 10 * s).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + 10 * s).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="${stroke}" stroke-width="${(2.2 * s).toFixed(2)}"/>`
    );
    for (const dx of [-8, -3, 2, 7]) {
      out.push(
        `<line x1="${(cx + dx * s).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + (dx - 3) * s).toFixed(1)}" y2="${(gy + 4.5 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`
      );
    }
    return out.join('');
  }

  if (support === 'fixed_y') {
    const gx = cx + side * 2 * s;
    out.push(
      `<line x1="${gx.toFixed(1)}" y1="${(cy - 10 * s).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(cy + 10 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(2.2 * s).toFixed(2)}"/>`
    );
    for (const dy of [-8, -3, 2, 7]) {
      out.push(
        `<line x1="${gx.toFixed(1)}" y1="${(cy + dy * s).toFixed(1)}" x2="${(gx + side * 4.5 * s).toFixed(1)}" y2="${(cy + (dy + 3) * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`
      );
    }
    return out.join('');
  }

  if (support === 'pin') {
    const ty = cy + 1.5 * s;
    const by = cy + 12 * s;
    out.push(
      `<polygon points="${cx.toFixed(1)},${ty.toFixed(1)} ${(cx - 7.5 * s).toFixed(1)},${by.toFixed(1)} ${(cx + 7.5 * s).toFixed(1)},${by.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${(1.3 * s).toFixed(2)}"/>`,
      `<line x1="${(cx - 10 * s).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(cx + 10 * s).toFixed(1)}" y2="${by.toFixed(1)}" stroke="${stroke}" stroke-width="${(1.45 * s).toFixed(2)}"/>`
    );
    for (const dx of [-7.5, -2.5, 2.5, 7.5]) {
      out.push(
        `<line x1="${(cx + dx * s).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(cx + (dx - 2.8) * s).toFixed(1)}" y2="${(by + 3.8 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.0 * s).toFixed(2)}"/>`
      );
    }
    return out.join('');
  }

  if (support === 'roller_x') {
    const ty = cy + 1.5 * s;
    const by = cy + 10.5 * s;
    const ry = by + 2.4 * s;
    const gy = by + 5.0 * s;
    out.push(
      `<polygon points="${cx.toFixed(1)},${ty.toFixed(1)} ${(cx - 7 * s).toFixed(1)},${by.toFixed(1)} ${(cx + 7 * s).toFixed(1)},${by.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${(1.25 * s).toFixed(2)}"/>`,
      `<circle cx="${(cx - 3.8 * s).toFixed(1)}" cy="${ry.toFixed(1)}" r="${(2.1 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
      `<circle cx="${(cx + 3.8 * s).toFixed(1)}" cy="${ry.toFixed(1)}" r="${(2.1 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
      `<line x1="${(cx - 10 * s).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + 10 * s).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="${stroke}" stroke-width="${(1.45 * s).toFixed(2)}"/>`
    );
    for (const dx of [-7.5, -2.5, 2.5, 7.5]) {
      out.push(
        `<line x1="${(cx + dx * s).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + (dx - 2.8) * s).toFixed(1)}" y2="${(gy + 3.4 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.0 * s).toFixed(2)}"/>`
      );
    }
    return out.join('');
  }

  if (support === 'roller_y') {
    const tx = cx + side * 1.5 * s;
    const bx = cx + side * 10.5 * s;
    const rx = bx + side * 2.4 * s;
    const gx = bx + side * 5.0 * s;
    out.push(
      `<polygon points="${tx.toFixed(1)},${cy.toFixed(1)} ${bx.toFixed(1)},${(cy - 7 * s).toFixed(1)} ${bx.toFixed(1)},${(cy + 7 * s).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${(1.25 * s).toFixed(2)}"/>`,
      `<circle cx="${rx.toFixed(1)}" cy="${(cy - 3.8 * s).toFixed(1)}" r="${(2.1 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
      `<circle cx="${rx.toFixed(1)}" cy="${(cy + 3.8 * s).toFixed(1)}" r="${(2.1 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
      `<line x1="${gx.toFixed(1)}" y1="${(cy - 10 * s).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(cy + 10 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.45 * s).toFixed(2)}"/>`
    );
    for (const dy of [-7.5, -2.5, 2.5, 7.5]) {
      out.push(
        `<line x1="${gx.toFixed(1)}" y1="${(cy + dy * s).toFixed(1)}" x2="${(gx + side * 3.4 * s).toFixed(1)}" y2="${(cy + (dy + 2.8) * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.0 * s).toFixed(2)}"/>`
      );
    }
    return out.join('');
  }

  if (support === 'guided_x') {
    const py = cy + 2.5 * s;
    const ry = py + 5.8 * s;
    const gy = py + 8.3 * s;
    out.push(
      `<rect x="${(cx - 7.5 * s).toFixed(1)}" y="${py.toFixed(1)}" width="${(15 * s).toFixed(1)}" height="${(3.8 * s).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${(1.2 * s).toFixed(2)}"/>`,
      `<circle cx="${(cx - 3.8 * s).toFixed(1)}" cy="${ry.toFixed(1)}" r="${(1.9 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
      `<circle cx="${(cx + 3.8 * s).toFixed(1)}" cy="${ry.toFixed(1)}" r="${(1.9 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
      `<line x1="${(cx - 10 * s).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + 10 * s).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="${stroke}" stroke-width="${(1.45 * s).toFixed(2)}"/>`
    );
    for (const dx of [-7.5, -2.5, 2.5, 7.5]) {
      out.push(
        `<line x1="${(cx + dx * s).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + (dx - 2.8) * s).toFixed(1)}" y2="${(gy + 3.4 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.0 * s).toFixed(2)}"/>`
      );
    }
    return out.join('');
  }

  // guided_y
  const px = cx + side * 2.5 * s;
  const rx = px + side * 5.8 * s;
  const gx = px + side * 8.3 * s;
  out.push(
    `<rect x="${(side > 0 ? px : px - 3.8 * s).toFixed(1)}" y="${(cy - 7.5 * s).toFixed(1)}" width="${(3.8 * s).toFixed(1)}" height="${(15 * s).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${(1.2 * s).toFixed(2)}"/>`,
    `<circle cx="${rx.toFixed(1)}" cy="${(cy - 3.8 * s).toFixed(1)}" r="${(1.9 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
    `<circle cx="${rx.toFixed(1)}" cy="${(cy + 3.8 * s).toFixed(1)}" r="${(1.9 * s).toFixed(2)}" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(1.1 * s).toFixed(2)}"/>`,
    `<line x1="${gx.toFixed(1)}" y1="${(cy - 10 * s).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(cy + 10 * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.45 * s).toFixed(2)}"/>`
  );
  for (const dy of [-7.5, -2.5, 2.5, 7.5]) {
    out.push(
      `<line x1="${gx.toFixed(1)}" y1="${(cy + dy * s).toFixed(1)}" x2="${(gx + side * 3.4 * s).toFixed(1)}" y2="${(cy + (dy + 2.8) * s).toFixed(1)}" stroke="${stroke}" stroke-width="${(1.0 * s).toFixed(2)}"/>`
    );
  }
  return out.join('');
}

function resolvePrimarySupportWord(
  origSupport: SupportType,
  releasedKinds?: Set<'support_rx' | 'support_ry'>
): { support: SupportType; transformed: boolean } {
  if (!releasedKinds || releasedKinds.size === 0) {
    return { support: origSupport, transformed: false };
  }
  const [origRx, origRy] = getSupportRestraints(origSupport);
  const keepRx = origRx && !releasedKinds.has('support_rx');
  const keepRy = origRy && !releasedKinds.has('support_ry');
  const next: SupportType =
    keepRx && keepRy ? 'pin' : keepRx ? 'roller_y' : keepRy ? 'roller_x' : 'free';
  return { support: next, transformed: next !== origSupport };
}

function renderTrussSupportSvgString(
  support: SupportType,
  cx: number,
  cy: number,
  cxAvg: number,
  transformed = false
): string {
  if (support === 'free') return '';
  const stroke = transformed ? '#0369A1' : '#334155';
  const fill = transformed ? '#E0F2FE' : '#E2E8F0';
  const out: string[] = [];

  if (support === 'pin' || support === 'fixed' || support === 'fixed_y') {
    const ty = cy + 3;
    const by = cy + 14;
    out.push(
      `<polygon points="${cx.toFixed(1)},${ty.toFixed(1)} ${(cx - 8).toFixed(1)},${by.toFixed(1)} ${(cx + 8).toFixed(1)},${by.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>`,
      `<line x1="${(cx - 11).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(cx + 11).toFixed(1)}" y2="${by.toFixed(1)}" stroke="${stroke}" stroke-width="1.5"/>`
    );
    for (const dx of [-8, -3, 2, 7]) {
      out.push(
        `<line x1="${(cx + dx).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(cx + dx - 3).toFixed(1)}" y2="${(by + 4).toFixed(1)}" stroke="${stroke}" stroke-width="1.1"/>`
      );
    }
    return out.join('');
  }

  if (support === 'roller_x' || support === 'guided_x') {
    const ty = cy + 3;
    const by = cy + 12.5;
    const ry = by + 2.6;
    const gy = by + 5.4;
    out.push(
      `<polygon points="${cx.toFixed(1)},${ty.toFixed(1)} ${(cx - 7.5).toFixed(1)},${by.toFixed(1)} ${(cx + 7.5).toFixed(1)},${by.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>`,
      `<circle cx="${(cx - 4.2).toFixed(1)}" cy="${ry.toFixed(1)}" r="2.3" fill="#FFFFFF" stroke="${stroke}" stroke-width="1.2"/>`,
      `<circle cx="${(cx + 4.2).toFixed(1)}" cy="${ry.toFixed(1)}" r="2.3" fill="#FFFFFF" stroke="${stroke}" stroke-width="1.2"/>`,
      `<line x1="${(cx - 11).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + 11).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="${stroke}" stroke-width="1.5"/>`
    );
    for (const dx of [-8, -3, 2, 7]) {
      out.push(
        `<line x1="${(cx + dx).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(cx + dx - 3).toFixed(1)}" y2="${(gy + 3.5).toFixed(1)}" stroke="${stroke}" stroke-width="1.0"/>`
      );
    }
    return out.join('');
  }

  // roller_y / guided_y
  const dir = cx >= cxAvg ? 1 : -1;
  const tx = cx + dir * 3;
  const bx = cx + dir * 12.5;
  const rx = bx + dir * 2.6;
  const gx = bx + dir * 5.4;
  out.push(
    `<polygon points="${tx.toFixed(1)},${cy.toFixed(1)} ${bx.toFixed(1)},${(cy - 7.5).toFixed(1)} ${bx.toFixed(1)},${(cy + 7.5).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>`,
    `<circle cx="${rx.toFixed(1)}" cy="${(cy - 4.2).toFixed(1)}" r="2.3" fill="#FFFFFF" stroke="${stroke}" stroke-width="1.2"/>`,
    `<circle cx="${rx.toFixed(1)}" cy="${(cy + 4.2).toFixed(1)}" r="2.3" fill="#FFFFFF" stroke="${stroke}" stroke-width="1.2"/>`,
    `<line x1="${gx.toFixed(1)}" y1="${(cy - 11).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(cy + 11).toFixed(1)}" stroke="${stroke}" stroke-width="1.5"/>`
  );
  for (const dy of [-8, -3, 2, 7]) {
    out.push(
      `<line x1="${gx.toFixed(1)}" y1="${(cy + dy).toFixed(1)}" x2="${(gx + dir * 3.5).toFixed(1)}" y2="${(cy + dy + 3).toFixed(1)}" stroke="${stroke}" stroke-width="1.0"/>`
    );
  }
  return out.join('');
}

function buildTrussSubSystemSvgString(
  result: FrameAnalysisResult,
  opts: {
    forcesByMember: Record<string, number>;
    cutBarIds: Set<string>;
    releasedSupportMap?: Map<string, Set<'support_rx' | 'support_ry'>>;
    activeRedundant?: {
      kind: 'internal_bar' | 'support_rx' | 'support_ry';
      targetId: string;
      symbol: string;
    };
    showLoads?: boolean;
  }
): string {
  const nodes = result.nodes;
  const members = result.members;
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);

  const W = 540;
  const H = 222;
  const padX = 66;
  const padTop = 34;
  const padBot = 54;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
  const toX = (x: number) => offX + (x - minX) * scale;
  const toY = (y: number) => offY + (maxY - y) * scale;
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const avgX = xs.reduce((a, b) => a + b, 0) / nodes.length;
  const avgY = ys.reduce((a, b) => a + b, 0) / nodes.length;
  const cxAvg = toX(avgX);
  const cyAvg = toY(avgY);
  const arrowColor = opts.showLoads ? '#D97706' : '#C026D3';

  const p: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<defs><marker id="subarr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${arrowColor}"/></marker></defs>`,
  ];

  for (const m of members) {
    const n1 = nodeMap.get(m.startNodeId);
    const n2 = nodeMap.get(m.endNodeId);
    if (!n1 || !n2) continue;
    const val = opts.forcesByMember[m.memberId] ?? 0;
    const absVal = Math.abs(val);
    const isCutBar = opts.cutBarIds.has(m.memberId);
    const isActiveCut =
      opts.activeRedundant?.kind === 'internal_bar' &&
      opts.activeRedundant.targetId === m.memberId;

    const x1 = toX(n1.x);
    const y1 = toY(n1.y);
    const x2 = toX(n2.x);
    const y2 = toY(n2.y);
    const mx = 0.5 * (x1 + x2);
    const my = 0.5 * (y1 + y2);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenPx = Math.hypot(dx, dy) || 1;
    const ux = dx / lenPx;
    const uy = dy / lenPx;

    const color = isActiveCut
      ? '#C026D3'
      : isCutBar
        ? '#CBD5E1'
        : absVal < 1e-4
          ? '#94A3B8'
          : val > 0
            ? '#0284C7'
            : '#E11D48';

    if (isActiveCut) {
      p.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(mx - ux * 16).toFixed(1)}" y2="${(my - uy * 16).toFixed(1)}" stroke="#C026D3" stroke-width="2.5" stroke-dasharray="5 3" marker-end="url(#subarr)"/>`,
        `<line x1="${x2.toFixed(1)}" y1="${y2.toFixed(1)}" x2="${(mx + ux * 16).toFixed(1)}" y2="${(my + uy * 16).toFixed(1)}" stroke="#C026D3" stroke-width="2.5" stroke-dasharray="5 3" marker-end="url(#subarr)"/>`
      );
    } else {
      p.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${isCutBar ? 1.2 : absVal > 1e-4 ? 2.6 : 1.4}"${isCutBar ? ' stroke-dasharray="4 4" opacity="0.55"' : ''}/>`
      );
    }

    if (absVal > 1e-4 || isActiveCut) {
      const txt = isActiveCut && opts.activeRedundant
        ? `${opts.activeRedundant.symbol}=1`
        : `${val > 0 ? '+' : ''}${fmtNum(val, opts.showLoads ? 1 : 2)}`;
      p.push(
        `<rect x="${(mx - 23).toFixed(1)}" y="${(my - 8).toFixed(1)}" width="46" height="15" rx="3.5" fill="#FFFFFF" stroke="${color}" stroke-width="0.9"/>`,
        `<text x="${mx.toFixed(1)}" y="${(my + 3).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="8.8" font-weight="700" fill="${color}">${escapeXml(txt)}</text>`
      );
    }
  }

  if (opts.showLoads) {
    for (const nl of result.model.nodalLoads) {
      const nd = nodeMap.get(nl.nodeId);
      if (!nd) continue;
      const cx = toX(nd.x);
      const cy = toY(nd.y);
      if (Math.abs(nl.fx) > 1e-5) {
        const dir = nl.fx > 0 ? 1 : -1;
        const sx = cx - dir * 32;
        p.push(
          `<line x1="${sx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(cx - dir * 6).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#D97706" stroke-width="2.2" marker-end="url(#subarr)"/>`,
          `<text x="${sx.toFixed(1)}" y="${(cy - 6).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="8.8" font-weight="800" fill="#B45309">${escapeXml(fmtNum(Math.abs(nl.fx), 1))}</text>`
        );
      }
      if (Math.abs(nl.fy) > 1e-5) {
        const isTop = cy <= cyAvg;
        const fyDown = nl.fy < 0;
        const len = 28;
        const yStart = isTop ? (fyDown ? cy - len - 6 : cy - 6) : fyDown ? cy + 6 : cy + len + 6;
        const yEnd = isTop ? (fyDown ? cy - 6 : cy - len - 6) : fyDown ? cy + len + 6 : cy + 6;
        const ly = isTop ? Math.min(yStart, yEnd) - 4 : Math.max(yStart, yEnd) + 10;
        p.push(
          `<line x1="${cx.toFixed(1)}" y1="${yStart.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yEnd.toFixed(1)}" stroke="#D97706" stroke-width="2.2" marker-end="url(#subarr)"/>`,
          `<text x="${cx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="8.8" font-weight="800" fill="#B45309">${escapeXml(fmtNum(Math.abs(nl.fy), 1))}</text>`
        );
      }
    }
  }

  if (opts.activeRedundant && opts.activeRedundant.kind !== 'internal_bar') {
    const nd = nodeMap.get(opts.activeRedundant.targetId);
    if (nd) {
      const cx = toX(nd.x);
      const cy = toY(nd.y);
      const lbl = `${opts.activeRedundant.symbol}=1`;
      if (opts.activeRedundant.kind === 'support_rx') {
        // X_k = +1 acts in +X (rightward): leaving node on right side, pushing into node on left side
        const onRight = cx >= cxAvg;
        const x1 = onRight ? cx + 7 : cx - 36;
        const x2 = onRight ? cx + 36 : cx - 7;
        p.push(
          `<line x1="${x1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#C026D3" stroke-width="2.5" marker-end="url(#subarr)"/>`,
          `<text x="${(onRight ? cx + 40 : cx - 40).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="${onRight ? 'start' : 'end'}" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="#C026D3">${escapeXml(lbl)}</text>`
        );
      } else {
        p.push(
          `<line x1="${cx.toFixed(1)}" y1="${(cy + 34).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(cy + 7).toFixed(1)}" stroke="#C026D3" stroke-width="2.5" marker-end="url(#subarr)"/>`,
          `<text x="${cx.toFixed(1)}" y="${(cy + 45).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="#C026D3">${escapeXml(lbl)}</text>`
        );
      }
    }
  }

  for (const n of nodes) {
    const cx = toX(n.x);
    const cy = toY(n.y);
    const primarySup = resolvePrimarySupportWord(n.support, opts.releasedSupportMap?.get(n.nodeId));
    p.push(
      renderTrussSupportSvgString(primarySup.support, cx, cy, cxAvg, primarySup.transformed),
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.2" fill="#FFFFFF" stroke="#334155" stroke-width="1.5"/>`,
      `<text x="${(cx - 6).toFixed(1)}" y="${(cy - 6).toFixed(1)}" text-anchor="end" font-family="Consolas,monospace" font-size="9" font-weight="700" fill="#1E293B">${escapeXml(n.nodeId)}</text>`
    );
  }
  p.push(`</svg>`);
  return p.join('');
}

function buildForceEnergyStepSvgString(
  result: FrameAnalysisResult,
  opts: {
    polysByMember: Record<string, PolySegment[]>;
    accentColor: string;
    redundants?: RedundantSpec[];
    activeRedundant?: RedundantSpec;
    queryTarget?: { nodeId: string; dof: QueryDof; label: string };
  }
): string {
  const nodes = result.nodes;
  const members = result.members;
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);

  const showExternalLoads = !opts.activeRedundant && !opts.queryTarget;
  const W = 540;
  const H = showExternalLoads ? 236 : 224;
  const padX = showExternalLoads ? 74 : 68;
  const padTop = showExternalLoads ? 48 : 36;
  const padBot = 54;
  const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
  const toX = (x: number) => offX + (x - minX) * scale;
  const toY = (y: number) => offY + (maxY - y) * scale;
  const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const memberMap = new Map(members.map((m) => [m.memberId, m]));
  const modelNodeMap = new Map(result.model.nodes.map((mn) => [mn.id, mn]));
  const isPureTruss = Boolean(result.truss?.applicable);

  const memberSamples = members.map((m) => {
    const segs = opts.polysByMember[m.memberId] ?? [];
    return { member: m, pts: samplePolySegmentsWord(segs, m.length) };
  });

  let maxAbsM = 0;
  for (const ms of memberSamples) {
    if (ms.member.isAxial) continue;
    for (const pt of ms.pts) {
      if (Math.abs(pt.val) > maxAbsM) maxAbsM = Math.abs(pt.val);
    }
  }
  const mScale = maxAbsM > 1e-6 ? 30 / maxAbsM : 0;

  const p: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<defs><marker id="fearr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="${opts.accentColor}"/></marker></defs>`,
  ];

  for (const { member: m, pts } of memberSamples) {
    const n1 = nodeMap.get(m.startNodeId);
    const n2 = nodeMap.get(m.endNodeId);
    if (!n1 || !n2) continue;
    const x1 = toX(n1.x);
    const y1 = toY(n1.y);
    const x2 = toX(n2.x);
    const y2 = toY(n2.y);

    if (m.isAxial) {
      const val = pts[0]?.val ?? 0;
      p.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${Math.abs(val) > 1e-4 ? opts.accentColor : '#94A3B8'}" stroke-width="2" stroke-dasharray="4 3"/>`
      );
      if (Math.abs(val) > 1e-4) {
        p.push(
          `<text x="${((x1 + x2) / 2).toFixed(1)}" y="${((y1 + y2) / 2 - 5).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="700" fill="${opts.accentColor}">N=${escapeXml(fmtNum(val, 2))}</text>`
        );
      }
      continue;
    }

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenPx = Math.hypot(dx, dy) || 1;
    const ux = dx / lenPx;
    const uy = dy / lenPx;
    const nx = dy / lenPx;
    const ny = -dx / lenPx;

    const polyPts: string[] = [`${x1.toFixed(1)},${y1.toFixed(1)}`];
    let peak = pts[0];
    for (const pt of pts) {
      const t = m.length > 1e-9 ? pt.x / m.length : 0;
      const bx = x1 + dx * t;
      const by = y1 + dy * t;
      polyPts.push(`${(bx + nx * pt.val * mScale).toFixed(1)},${(by + ny * pt.val * mScale).toFixed(1)}`);
      if (Math.abs(pt.val) > Math.abs(peak.val)) peak = pt;
    }
    polyPts.push(`${x2.toFixed(1)},${y2.toFixed(1)}`);

    if (mScale > 0 && Math.abs(peak.val) > 1e-4) {
      p.push(
        `<polygon points="${polyPts.join(' ')}" fill="${opts.accentColor}" fill-opacity="0.14" stroke="${opts.accentColor}" stroke-width="1.6"/>`
      );
    }
    p.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#334155" stroke-width="2.2"/>`
    );

    // Flush member-end hinge circles (original hinges or released redundant hinges)
    const isRedStartHinge = Boolean(
      opts.redundants?.some((r) => r.kind === 'member_hinge_start' && r.targetId === m.memberId)
    );
    const isRedEndHinge = Boolean(
      opts.redundants?.some((r) => r.kind === 'member_hinge_end' && r.targetId === m.memberId)
    );
    const mnStart = modelNodeMap.get(m.startNodeId);
    const mnEnd = modelNodeMap.get(m.endNodeId);
    const nodeStartHinge = mnStart ? getEffectiveInternalJoint(mnStart) === 'hinge' : false;
    const nodeEndHinge = mnEnd ? getEffectiveInternalJoint(mnEnd) === 'hinge' : false;
    if (!isPureTruss && (m.releaseStart === 'hinge' || isRedStartHinge) && !nodeStartHinge) {
      p.push(
        `<circle cx="${(x1 + ux * 6.5).toFixed(1)}" cy="${(y1 + uy * 6.5).toFixed(1)}" r="3.4" fill="#FFFFFF" stroke="${isRedStartHinge ? '#C026D3' : '#0F172A'}" stroke-width="1.6"/>`
      );
    }
    if (!isPureTruss && (m.releaseEnd === 'hinge' || isRedEndHinge) && !nodeEndHinge) {
      p.push(
        `<circle cx="${(x2 - ux * 6.5).toFixed(1)}" cy="${(y2 - uy * 6.5).toFixed(1)}" r="3.4" fill="#FFFFFF" stroke="${isRedEndHinge ? '#C026D3' : '#0F172A'}" stroke-width="1.6"/>`
      );
    }

    if (Math.abs(peak.val) > 1e-4) {
      const peakT = m.length > 1e-9 ? peak.x / m.length : 0.5;
      const pbx = x1 + dx * peakT;
      const pby = y1 + dy * peakT;
      const plx = Math.max(22, Math.min(W - 22, pbx + nx * (peak.val * mScale + (peak.val >= 0 ? 10 : -10))));
      const ply = Math.max(14, Math.min(H - 8, pby + ny * (peak.val * mScale + (peak.val >= 0 ? 10 : -10)) + 3));
      p.push(
        `<text x="${plx.toFixed(1)}" y="${ply.toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="700" fill="${opts.accentColor}">${escapeXml(fmtNum(peak.val, 2))}</text>`
      );
    }
  }

  const pushArrowAt = (nodeId: string, kind: 'fx' | 'fy' | 'mz_ccw' | 'mz_cw', badge: string) => {
    const nd = nodeMap.get(nodeId);
    if (!nd) return;
    const cx = toX(nd.x);
    const cy = toY(nd.y);
    const onRight = cx >= cxAvg;
    if (kind === 'fx') {
      // Positive +X always points rightward (leaving node on right side, pushing into node on left side)
      const ax1 = onRight ? cx + 7 : cx - 35;
      const ax2 = onRight ? cx + 35 : cx - 7;
      p.push(
        `<line x1="${ax1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${ax2.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${opts.accentColor}" stroke-width="2.5" marker-end="url(#fearr)"/>`,
        `<text x="${(onRight ? cx + 38 : cx - 38).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="${onRight ? 'start' : 'end'}" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="${opts.accentColor}">${escapeXml(badge)}</text>`
      );
    } else if (kind === 'fy') {
      p.push(
        `<line x1="${cx.toFixed(1)}" y1="${(cy + 38).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(cy + 10).toFixed(1)}" stroke="${opts.accentColor}" stroke-width="2.5" marker-end="url(#fearr)"/>`,
        `<text x="${cx.toFixed(1)}" y="${(cy + 49).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="${opts.accentColor}">${escapeXml(badge)}</text>`
      );
    } else if (kind === 'mz_ccw') {
      // Counter-clockwise (CCW ↺) moment arc in SVG y-down coordinates (sweep-flag = 0), matching support_mz / spring_ktheta
      p.push(
        `<path d="M ${(cx + 11).toFixed(1)} ${(cy - 7).toFixed(1)} A 13 13 0 1 0 ${(cx - 5).toFixed(1)} ${(cy + 12).toFixed(1)}" fill="none" stroke="${opts.accentColor}" stroke-width="2.2" marker-end="url(#fearr)"/>`,
        `<text x="${(onRight ? cx + 16 : cx - 16).toFixed(1)}" y="${(cy - 10).toFixed(1)}" text-anchor="${onRight ? 'start' : 'end'}" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="${opts.accentColor}">${escapeXml(badge)}</text>`
      );
    } else {
      // Clockwise (CW ↻) moment arc in SVG y-down coordinates (sweep-flag = 1), matching Q=1 unit CW rotation query
      p.push(
        `<path d="M ${(cx - 11).toFixed(1)} ${(cy - 7).toFixed(1)} A 13 13 0 1 1 ${(cx + 5).toFixed(1)} ${(cy + 12).toFixed(1)}" fill="none" stroke="${opts.accentColor}" stroke-width="2.2" marker-end="url(#fearr)"/>`,
        `<text x="${(onRight ? cx + 16 : cx - 16).toFixed(1)}" y="${(cy - 10).toFixed(1)}" text-anchor="${onRight ? 'start' : 'end'}" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="${opts.accentColor}">${escapeXml(badge)}</text>`
      );
    }
  };

  if (opts.activeRedundant) {
    const r = opts.activeRedundant;
    const sym = `${r.symbol}=1`;
    if (r.kind === 'support_rx' || r.kind === 'spring_kx') pushArrowAt(r.targetId, 'fx', sym);
    else if (r.kind === 'support_ry' || r.kind === 'spring_ky') pushArrowAt(r.targetId, 'fy', sym);
    else if (r.kind === 'support_mz' || r.kind === 'spring_ktheta') pushArrowAt(r.targetId, 'mz_ccw', `${sym} (↺)`);
    else if (r.kind === 'member_hinge_start' || r.kind === 'member_hinge_end') {
      const m = memberMap.get(r.targetId);
      const nStart = m ? nodeMap.get(m.startNodeId) : undefined;
      const nEnd = m ? nodeMap.get(m.endNodeId) : undefined;
      if (m && nStart && nEnd) {
        const x1 = toX(nStart.x);
        const y1 = toY(nStart.y);
        const x2 = toX(nEnd.x);
        const y2 = toY(nEnd.y);
        const isStart = r.kind === 'member_hinge_start';
        const hx = isStart ? x1 : x2;
        const hy = isStart ? y1 : y2;
        const dx = isStart ? x2 - x1 : x1 - x2;
        const dy = isStart ? y2 - y1 : y1 - y2;
        const len = Math.hypot(dx, dy) || 1;
        const dirX = dx / len;
        const dirY = dy / len;
        const mx = hx + dirX * 14;
        const my = hy + dirY * 14;
        const jx = hx - dirX * 12;
        const jy = hy - dirY * 12;
        const lx = Math.max(24, Math.min(W - 24, hx));
        const ly = Math.max(14, Math.min(H - 8, hy - 18));
        p.push(
          `<path d="M ${(mx + 6.5).toFixed(1)} ${(my - 4.7).toFixed(1)} A 8 8 0 1 0 ${(mx - 3.1).toFixed(1)} ${(my + 7.4).toFixed(1)}" fill="none" stroke="${opts.accentColor}" stroke-width="2" marker-end="url(#fearr)"/>`,
          `<path d="M ${(jx - 6.5).toFixed(1)} ${(jy - 4.7).toFixed(1)} A 8 8 0 1 1 ${(jx + 3.1).toFixed(1)} ${(jy + 7.4).toFixed(1)}" fill="none" stroke="${opts.accentColor}" stroke-width="2" marker-end="url(#fearr)"/>`,
          `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="${opts.accentColor}">${escapeXml(sym)}</text>`
        );
      }
    } else if (r.kind === 'member_axial') {
      const m = memberMap.get(r.targetId);
      const nStart = m ? nodeMap.get(m.startNodeId) : undefined;
      const nEnd = m ? nodeMap.get(m.endNodeId) : undefined;
      if (m && nStart && nEnd) {
        const x1 = toX(nStart.x);
        const y1 = toY(nStart.y);
        const x2 = toX(nEnd.x);
        const y2 = toY(nEnd.y);
        const mx = 0.5 * (x1 + x2);
        const my = 0.5 * (y1 + y2);
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const ux = (x2 - x1) / len;
        const uy = (y2 - y1) / len;
        p.push(
          `<line x1="${(mx - ux * 24).toFixed(1)}" y1="${(my - uy * 24).toFixed(1)}" x2="${(mx - ux * 5).toFixed(1)}" y2="${(my - uy * 5).toFixed(1)}" stroke="${opts.accentColor}" stroke-width="2.2" marker-end="url(#fearr)"/>`,
          `<line x1="${(mx + ux * 24).toFixed(1)}" y1="${(my + uy * 24).toFixed(1)}" x2="${(mx + ux * 5).toFixed(1)}" y2="${(my + uy * 5).toFixed(1)}" stroke="${opts.accentColor}" stroke-width="2.2" marker-end="url(#fearr)"/>`,
          `<text x="${mx.toFixed(1)}" y="${(my - 12).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" font-weight="800" fill="${opts.accentColor}">${escapeXml(sym)}</text>`
        );
      }
    }
  }
  if (showExternalLoads) {
    p.push(
      renderExternalLoadsSvgString(
        result.model,
        toX,
        toY,
        W,
        H,
        'fe-ext',
        isPureTruss,
        true
      )
    );
  }
  if (opts.queryTarget) {
    pushArrowAt(
      opts.queryTarget.nodeId,
      opts.queryTarget.dof === 'ux' ? 'fx' : opts.queryTarget.dof === 'uy' ? 'fy' : 'mz_cw',
      opts.queryTarget.dof === 'theta' ? `${opts.queryTarget.label} (↻)` : opts.queryTarget.label
    );
  }

  for (const n of nodes) {
    const cx = toX(n.x);
    const cy = toY(n.y);
    const mn = modelNodeMap.get(n.nodeId);
    const isHingeJoint = isPureTruss || (mn ? getEffectiveInternalJoint(mn) === 'hinge' : false);
    const primarySup = resolvePrimaryFrameSupportWord(n.support, n.nodeId, opts.redundants);
    const supSvg = renderFrameSupportSvgString(primarySup.support, cx, cy, cxAvg, primarySup.transformed, 1.0);
    if (supSvg) p.push(supSvg);
    if (isHingeJoint) {
      p.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.4" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.5"/>`
      );
    }
    p.push(
      `<text x="${(cx - 6).toFixed(1)}" y="${(cy - 6).toFixed(1)}" text-anchor="end" font-family="Consolas,monospace" font-size="9" font-weight="700" fill="#1E293B">${escapeXml(n.nodeId)}</text>`
    );
  }
  p.push(`</svg>`);
  return p.join('');
}

async function buildStepDiagramAssets(
  result: FrameAnalysisResult,
  selectedMethods: FrameSolutionMethod[],
  castiglianoConfig?: TrussCastiglianoConfig
): Promise<Record<string, DiagramImageAsset>> {
  const images: Record<string, DiagramImageAsset> = {};
  const fUnit = result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const needSet = new Set(selectedMethods);

  // 1. Truss Method of Joints per-joint FBD
  if (needSet.has('truss_joints') && result.truss?.applicable && result.truss.joints.applicable) {
    for (const st of result.truss.joints.steps) {
      const svg = buildJointFbdSvgString(st, fUnit);
      const data = await svgStringToPngBytes(svg, 420, 315);
      if (data && data.length > 0) {
        images[`truss_joint_${st.step}`] = {
          title: `圖：節點 ${st.nodeId} 自由體圖 (FBD)`,
          data,
          width: 240,
          height: 180,
        };
      }
    }
  }

  // 2. Truss Method of Sections per-cut FBD
  if (needSet.has('truss_sections') && result.truss?.applicable && result.truss.sections.applicable) {
    for (const cut of result.truss.sections.cuts) {
      const svg = buildTrussSectionSvgString(result, cut);
      const data = await svgStringToPngBytes(svg, 720, 282);
      if (data && data.length > 0) {
        images[`truss_section_${cut.cutIndex}`] = {
          title: `圖：${cut.label} 切斷剖面自由體圖`,
          data,
          width: 460,
          height: 180,
        };
      }
    }
  }

  // 3a. Indeterminate Truss Loop Method N0 + X_k = 1 diagrams (<= 3 indeterminacy)
  if (
    needSet.has('truss_loop') &&
    result.truss?.applicable &&
    result.truss.indeterminacy > 0 &&
    result.truss.indeterminacy <= 3 &&
    result.truss.loop.indeterminate
  ) {
    const indet = result.truss.loop.indeterminate;
    const cutBarIds = new Set(
      indet.redundants.filter((r) => r.kind === 'internal_bar').map((r) => r.targetId)
    );
    const loopReleasedMap = new Map<string, Set<'support_rx' | 'support_ry'>>();
    for (const r of indet.redundants) {
      if (r.kind !== 'internal_bar') {
        const set = loopReleasedMap.get(r.targetId) ?? new Set<'support_rx' | 'support_ry'>();
        set.add(r.kind);
        loopReleasedMap.set(r.targetId, set);
      }
    }
    const n0Svg = buildTrussSubSystemSvgString(result, {
      forcesByMember: indet.primaryForces,
      cutBarIds,
      releasedSupportMap: loopReleasedMap,
      showLoads: true,
    });
    const n0Data = await svgStringToPngBytes(n0Svg, 720, 296);
    if (n0Data && n0Data.length > 0) {
      images['truss_sub_n0'] = {
        title: `圖：基本靜定桁架（外載重作用）— N₀ 軸力解析圖（單位：${fUnit}）`,
        data: n0Data,
        width: 460,
        height: 189,
      };
    }
    for (let idx = 0; idx < indet.redundants.length; idx++) {
      const r = indet.redundants[idx];
      const uSvg = buildTrussSubSystemSvgString(result, {
        forcesByMember: r.unitForces,
        cutBarIds,
        releasedSupportMap: loopReleasedMap,
        activeRedundant: { kind: r.kind, targetId: r.targetId, symbol: r.symbol },
      });
      const uData = await svgStringToPngBytes(uSvg, 720, 296);
      if (uData && uData.length > 0) {
        images[`truss_sub_unit_${idx}`] = {
          title: `圖：取第 ${idx + 1} 個冗力（${r.symbol} = 1）— nₑ,${idx + 1} 解析圖（${r.description}）`,
          data: uData,
          width: 460,
          height: 189,
        };
      }
    }
  }

  // 3b. Generalized Castigliano N0 + X_k = 1 diagrams honoring user's exact castiglianoConfig
  if (needSet.has('truss_castigliano') && result.truss?.applicable && result.truss.indeterminacy > 0) {
    const cfg = castiglianoConfig ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG;
    const gc = solveTrussGeneralizedCastigliano(
      result.model,
      result.nodes,
      result.members,
      cfg.preference,
      cfg.customIds,
      cfg.effects
    );
    if (gc.applicable && gc.indeterminacy <= 3) {
      const cutBarIds = new Set(
        gc.redundants
          .filter((r) => r.candidate.kind === 'internal_bar')
          .map((r) => r.candidate.targetId)
      );
      const gcReleasedMap = new Map<string, Set<'support_rx' | 'support_ry'>>();
      for (const r of gc.redundants) {
        if (r.candidate.kind !== 'internal_bar') {
          const set =
            gcReleasedMap.get(r.candidate.targetId) ?? new Set<'support_rx' | 'support_ry'>();
          set.add(r.candidate.kind);
          gcReleasedMap.set(r.candidate.targetId, set);
        }
      }

      // Step 01 primary truss & selected redundants config diagram (with transformed supports)
      {
        const nodes = result.nodes;
        const members = result.members;
        const xs = nodes.map((n) => n.x);
        const ys = nodes.map((n) => n.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const spanX = Math.max(1e-3, maxX - minX);
        const spanY = Math.max(1e-3, maxY - minY);
        const W = 540;
        const H = 232;
        const padX = 72;
        const padTop = 44;
        const padBot = 58;
        const scale = Math.min((W - 2 * padX) / spanX, (H - padTop - padBot) / spanY);
        const offX = (W - spanX * scale) / 2;
        const offY = padTop + (H - padTop - padBot - spanY * scale) / 2;
        const toX = (x: number) => offX + (x - minX) * scale;
        const toY = (y: number) => offY + (maxY - y) * scale;
        const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
        const cxAvg = toX(xs.reduce((a, b) => a + b, 0) / nodes.length);
        const cutMap = new Map<string, string>();
        for (const r of gc.redundants) {
          if (r.candidate.kind === 'internal_bar') cutMap.set(r.candidate.targetId, r.symbol);
        }
        const p: string[] = [
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
          `<rect width="${W}" height="${H}" fill="#FFFFFF"/>`,
          `<defs><marker id="gcpri" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#C026D3"/></marker></defs>`,
        ];
        for (const m of members) {
          const n1 = nodeMap.get(m.startNodeId);
          const n2 = nodeMap.get(m.endNodeId);
          if (!n1 || !n2) continue;
          const sym = cutMap.get(m.memberId);
          const x1 = toX(n1.x);
          const y1 = toY(n1.y);
          const x2 = toX(n2.x);
          const y2 = toY(n2.y);
          p.push(
            `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${sym ? '#C026D3' : '#475569'}" stroke-width="${sym ? 2.6 : 1.8}"${sym ? ' stroke-dasharray="6 4"' : ''}/>`
          );
          if (sym) {
            const mx = 0.5 * (x1 + x2);
            const my = 0.5 * (y1 + y2);
            p.push(
              `<rect x="${(mx - 22).toFixed(1)}" y="${(my - 8).toFixed(1)}" width="44" height="16" rx="4" fill="#FFFFFF" stroke="#C026D3" stroke-width="1.1"/>`,
              `<text x="${mx.toFixed(1)}" y="${(my + 3.5).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="9.5" font-weight="800" fill="#C026D3">${escapeXml(sym)}</text>`
            );
          }
        }
        p.push(renderExternalLoadsSvgString(result.model, toX, toY, W, H, 'gcpri-ext', true, true));
        for (const r of gc.redundants) {
          if (r.candidate.kind === 'internal_bar') continue;
          const nd = nodeMap.get(r.candidate.targetId);
          if (!nd) continue;
          const cx = toX(nd.x);
          const cy = toY(nd.y);
          if (r.candidate.kind === 'support_rx') {
            const onRight = cx >= cxAvg;
            const x1 = onRight ? cx + 8 : cx - 38;
            const x2 = onRight ? cx + 38 : cx - 8;
            p.push(
              `<line x1="${x1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#C026D3" stroke-width="2.4" marker-end="url(#gcpri)"/>`,
              `<text x="${(onRight ? cx + 42 : cx - 42).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" text-anchor="${onRight ? 'start' : 'end'}" font-family="Consolas,monospace" font-size="10" font-weight="800" fill="#C026D3">${escapeXml(r.symbol)}</text>`
            );
          } else {
            p.push(
              `<line x1="${cx.toFixed(1)}" y1="${(cy + 36).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(cy + 8).toFixed(1)}" stroke="#C026D3" stroke-width="2.4" marker-end="url(#gcpri)"/>`,
              `<text x="${cx.toFixed(1)}" y="${(cy + 47).toFixed(1)}" text-anchor="middle" font-family="Consolas,monospace" font-size="10" font-weight="800" fill="#C026D3">${escapeXml(r.symbol)}</text>`
            );
          }
        }
        for (const n of nodes) {
          const cx = toX(n.x);
          const cy = toY(n.y);
          const primarySup = resolvePrimarySupportWord(n.support, gcReleasedMap.get(n.nodeId));
          p.push(
            renderTrussSupportSvgString(primarySup.support, cx, cy, cxAvg, primarySup.transformed),
            `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.2" fill="#FFFFFF" stroke="#334155" stroke-width="1.5"/>`,
            `<text x="${(cx - 6).toFixed(1)}" y="${(cy - 6).toFixed(1)}" text-anchor="end" font-family="Consolas,monospace" font-size="9" font-weight="700" fill="#1E293B">${escapeXml(n.nodeId)}</text>`
          );
        }
        p.push(`</svg>`);
        const priData = await svgStringToPngBytes(p.join(''), 720, 310);
        if (priData && priData.length > 0) {
          images['truss_gc_primary'] = {
            title: '圖 1.1：基本靜定桁架與所選幾何贅力配置圖（解除贅力後支承已同步轉換）',
            data: priData,
            width: 460,
            height: 184,
          };
        }
      }

      const n0Forces = Object.fromEntries(gc.memberRows.map((row) => [row.memberId, row.n0]));
      const n0Svg = buildTrussSubSystemSvgString(result, {
        forcesByMember: n0Forces,
        cutBarIds,
        releasedSupportMap: gcReleasedMap,
        showLoads: true,
      });
      const n0Data = await svgStringToPngBytes(n0Svg, 720, 296);
      if (n0Data && n0Data.length > 0) {
        images['truss_gc_n0'] = {
          title: `圖 2.0：基本靜定桁架（外載重作用，解除全部贅力）— N₀ 軸力解析圖（單位：${fUnit}）`,
          data: n0Data,
          width: 460,
          height: 189,
        };
      }
      for (let idx = 0; idx < gc.redundants.length; idx++) {
        const r = gc.redundants[idx];
        const uSvg = buildTrussSubSystemSvgString(result, {
          forcesByMember: r.unitForces,
          cutBarIds,
          releasedSupportMap: gcReleasedMap,
          activeRedundant: {
            kind: r.candidate.kind,
            targetId: r.candidate.targetId,
            symbol: r.symbol,
          },
        });
        const uData = await svgStringToPngBytes(uSvg, 720, 296);
        if (uData && uData.length > 0) {
          images[`truss_gc_unit_${idx}`] = {
            title: `圖 2.${idx + 1}：取第 ${idx + 1} 個贅力（${r.symbol} = 1）— nₑ,${idx + 1} 解析圖（${r.candidate.label}）`,
            data: uData,
            width: 460,
            height: 189,
          };
        }
      }
    }
  }

  // 4. Frame Force / Energy methods M0, m_k (X_k=1), M, m̄ (Q=1) diagrams
  const fe = result.forceEnergy;
  const forceIndetCount = fe.applicable ? fe.indeterminacy : result.staticCheck.staticIndeterminacy;
  const needFrameGc = needSet.has('truss_castigliano') && !result.truss?.applicable;
  if (fe.applicable && (forceIndetCount <= 3 || needFrameGc)) {
    if (needSet.has('consistent_deformation') || needSet.has('least_work') || needFrameGc) {
      const m0Svg = buildForceEnergyStepSvgString(result, {
        polysByMember: Object.fromEntries(fe.memberFunctions.map((mf) => [mf.memberId, mf.m0Poly])),
        accentColor: '#0284C7',
        redundants: fe.redundants,
      });
      const m0Data = await svgStringToPngBytes(m0Svg, 720, 298);
      if (m0Data && m0Data.length > 0) {
        images['fe_m0'] = {
          title: '圖：基本靜定結構（外載重作用）— M₀(x) 解析圖',
          data: m0Data,
          width: 460,
          height: 190,
        };
      }
      for (let idx = 0; idx < fe.redundants.length; idx++) {
        const r = fe.redundants[idx];
        const mkSvg = buildForceEnergyStepSvgString(result, {
          polysByMember: Object.fromEntries(
            fe.memberFunctions.map((mf) => [mf.memberId, mf.miPolys[idx] ?? []])
          ),
          accentColor: '#C026D3',
          redundants: fe.redundants,
          activeRedundant: r,
        });
        const mkData = await svgStringToPngBytes(mkSvg, 720, 298);
        if (mkData && mkData.length > 0) {
          images[`fe_unit_${r.index}`] = {
            title: `圖：取第 ${idx + 1} 個贅力（${r.symbol} = 1）— m_${idx + 1}(x) 解析圖（${r.description}）`,
            data: mkData,
            width: 460,
            height: 190,
          };
        }
      }
    }

    if (needFrameGc && fe.indeterminacy > 0) {
      const cfg = castiglianoConfig ?? DEFAULT_TRUSS_CASTIGLIANO_CONFIG;
      const gcFrame = solveFrameGeneralizedCastigliano(result, cfg.effects);
      if (gcFrame.applicable) {
        const gcFinalSvg = buildForceEnergyStepSvgString(result, {
          polysByMember: gcFrame.finalMPolysByMember,
          accentColor: '#059669',
        });
        const gcFinalData = await svgStringToPngBytes(gcFinalSvg, 720, 298);
        if (gcFinalData && gcFinalData.length > 0) {
          images['fe_gc_final'] = {
            title: gcFrame.hasActiveEffects
              ? '圖：廣義卡二最終彎矩圖 M(x)（含外載重＋支承變位／溫差／誤差效應）'
              : '圖：廣義卡二最終彎矩圖 M(x)',
            data: gcFinalData,
            width: 460,
            height: 190,
          };
        }
      }
    }

    if (forceIndetCount <= 3 && (needSet.has('unit_load') || needSet.has('castigliano'))) {
      const fSvg = buildForceEnergyStepSvgString(result, {
        polysByMember: Object.fromEntries(
          fe.memberFunctions.map((mf) => [mf.memberId, mf.finalMPoly])
        ),
        accentColor: '#0284C7',
      });
      const fData = await svgStringToPngBytes(fSvg, 720, 298);
      if (fData && fData.length > 0) {
        images['fe_final'] = {
          title: '圖：實功系統 — 最終內力 M(x) 解析圖',
          data: fData,
          width: 460,
          height: 190,
        };
      }
      const qSvg = buildForceEnergyStepSvgString(result, {
        polysByMember: Object.fromEntries(
          fe.memberFunctions.map((mf) => [mf.memberId, mf.mQueryPoly])
        ),
        accentColor: '#7C3AED',
        redundants: fe.redundants,
        queryTarget: {
          nodeId: fe.query.nodeId,
          dof: fe.query.dof,
          label: 'Q=1',
        },
      });
      const qData = await svgStringToPngBytes(qSvg, 720, 298);
      if (qData && qData.length > 0) {
        images['fe_query'] = {
          title: `圖：單位虛力／虛擬廣義力系統（${fe.query.unitLoadLabel}）— m̄(x) 解析圖`,
          data: qData,
          width: 460,
          height: 190,
        };
      }
    }
  }

  return images;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Builds the exact preview model for the Word (.docx) document using the same
 * children & rasterized diagram assets, so users can inspect every paragraph,
 * formula, table, and embedded figure before downloading.
 */
export async function buildFrameWordPreview(
  options: FrameWordExportOptions
): Promise<FrameWordPreviewResult> {
  let diagramImages = options.diagramImages ?? [];
  if (options.includeDiagrams && diagramImages.length === 0) {
    diagramImages = await buildDiagramAssets(options.result);
  }
  let influenceLineItems = options.influenceLineItems ?? [];
  if (options.includeInfluenceLines && influenceLineItems.length === 0) {
    influenceLineItems = await buildInfluenceLineExportBundle(
      options.result,
      options.influenceLineSelection
    );
  }
  const stepImages =
    options.stepImages ??
    (await buildStepDiagramAssets(
      options.result,
      options.selectedMethods,
      options.castiglianoConfig
    ));

  const resolvedOptions: FrameWordExportOptions = {
    ...options,
    diagramImages,
    influenceLineItems,
    stepImages,
  };
  const { children, titleName, selectedLabels } = buildFrameWordChildren(resolvedOptions);
  const blocks: FrameWordPreviewBlock[] = [];
  for (const child of children) {
    const block = previewBlockMap.get(child);
    if (block) blocks.push(block);
  }

  return {
    title: titleName,
    fileName: computeWordFileName(resolvedOptions),
    selectedLabels,
    blocks,
    diagramImages,
    stepImages,
    influenceLineItems,
  };
}

/**
 * Serializes preview blocks into clean Markdown with optional block indices (`#01`)
 * so users can paste the full exported Word content or a chapter into Google AI Studio
 * and pinpoint exact edits.
 */
export function serializeWordPreviewBlocksToMarkdown(
  blocks: FrameWordPreviewBlock[],
  options?: { includeBlockNumbers?: boolean; startIndex?: number }
): string {
  const showNum = options?.includeBlockNumbers ?? true;
  const baseIdx = options?.startIndex ?? 1;
  const lines: string[] = [];

  blocks.forEach((b, i) => {
    const tag = showNum ? `[#${String(baseIdx + i).padStart(2, '0')}] ` : '';
    switch (b.kind) {
      case 'title':
        lines.push(`# ${tag}${b.text}`, '');
        break;
      case 'subtitle':
        lines.push(`> ${tag}${b.text}`, '');
        break;
      case 'h1':
        if (b.pageBreakBefore) lines.push('---', '');
        lines.push(`## ${tag}${b.text}`, '');
        break;
      case 'h2':
        lines.push(`### ${tag}${b.text}`, '');
        break;
      case 'body': {
        const prefix = b.indent ? '  ' : '';
        lines.push(`${prefix}${tag}${b.bold ? `**${b.text}**` : b.text}`, '');
        break;
      }
      case 'formula':
        lines.push(`> ${tag}${b.label ? `**${b.label}**：` : ''}\`${b.text}\``, '');
        break;
      case 'warning':
        lines.push(`> ⚠ ${tag}${b.text}`, '');
        break;
      case 'callout':
        lines.push(`> ℹ ${tag}${b.text}`, '');
        break;
      case 'table': {
        if (showNum) lines.push(`${tag}表格（${b.rows.length} 列）：`);
        const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        lines.push(`| ${b.headers.map(esc).join(' | ')} |`);
        lines.push(`| ${b.headers.map(() => '---').join(' | ')} |`);
        for (const row of b.rows) {
          lines.push(`| ${row.map(esc).join(' | ')} |`);
        }
        lines.push('');
        break;
      }
      case 'image':
        lines.push(
          `${tag}[附圖：${b.title ?? '結構分析圖'}（${b.width}×${b.height} px）]`,
          ''
        );
        break;
      case 'footer':
        lines.push(`---`, `*${tag}${b.text}*`, '');
        break;
    }
  });

  return lines.join('\n').trim();
}

/**
 * Generates and downloads a Word (.docx) file containing the selected
 * structural analysis solution methods and optional summary / symmetry / diagrams / influence lines.
 */
export async function exportFrameWordReport(options: FrameWordExportOptions): Promise<string> {
  let diagramImages = options.diagramImages ?? [];
  if (options.includeDiagrams && diagramImages.length === 0) {
    diagramImages = await buildDiagramAssets(options.result);
  }
  let influenceLineItems = options.influenceLineItems ?? [];
  if (options.includeInfluenceLines && influenceLineItems.length === 0) {
    influenceLineItems = await buildInfluenceLineExportBundle(
      options.result,
      options.influenceLineSelection
    );
  }
  const stepImages =
    options.stepImages ??
    (await buildStepDiagramAssets(
      options.result,
      options.selectedMethods,
      options.castiglianoConfig
    ));

  const doc = buildFrameWordDocument({
    ...options,
    diagramImages,
    influenceLineItems,
    stepImages,
  });

  const blob = await Packer.toBlob(doc);
  const fileName = computeWordFileName(options);
  triggerBlobDownload(blob, fileName);
  return fileName;
}
