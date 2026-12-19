import {
  AlignmentType,
  BorderStyle,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  type ISectionPropertiesOptions,
  Math as DocxMath,
  type MathComponent,
  MathCurlyBrackets,
  MathFraction,
  MathIntegral,
  MathRadical,
  MathRoundBrackets,
  MathRun,
  MathSquareBrackets,
  MathSubScript,
  MathSubSuperScript,
  MathSum,
  MathSuperScript,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import type { HiResImageAsset } from './hiresReportEngine';

// ============================================================================
// Engineering Palette & Typography Constants
// ============================================================================

export const ENG_FONT_CJK = 'Microsoft JhengHei';
export const ENG_FONT_LATIN = 'Calibri';
export const ENG_FONT_MONO = 'Consolas';

export const ENG_COLOR = {
  navy: '0F172A',
  navyMid: '1E3A5F',
  sky: '0284C7',
  skyDark: '0369A1',
  skyLight: 'E0F2FE',
  slate900: '0F172A',
  slate700: '334155',
  slate600: '475569',
  slate500: '64748B',
  slate300: 'CBD5E1',
  slate200: 'E2E8F0',
  slate100: 'F1F5F9',
  slate50: 'F8FAFC',
  white: 'FFFFFF',
  pass: '047857',
  passBg: 'ECFDF5',
  passBorder: '6EE7B7',
  fail: 'B91C1C',
  failBg: 'FEF2F2',
  failBorder: 'FCA5A5',
  warn: 'B45309',
  warnBg: 'FFFBEB',
  warnBorder: 'FCD34D',
} as const;

// ============================================================================
// Native Microsoft Word OMML Math Parser (LaTeX + Engineering Notation -> docx Math)
// ============================================================================

const LATEX_SYMBOLS: Record<string, string> = {
  // Lowercase Greek
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'ϕ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  // Uppercase Greek
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  // Operators & Relations
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  iff: '⇔',
  forall: '∀',
  exists: '∃',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  cup: '∪',
  cap: '∩',
  dots: '…',
  cdots: '⋯',
  ldots: '…',
  vdots: '⋮',
  circ: '°',
  degree: '°',
  prime: '′',
  ell: 'ℓ',
  perp: '⊥',
  parallel: '∥',
  angle: '∠',
  // Named math functions
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  cot: 'cot',
  sec: 'sec',
  csc: 'csc',
  arcsin: 'arcsin',
  arccos: 'arccos',
  arctan: 'arctan',
  sinh: 'sinh',
  cosh: 'cosh',
  tanh: 'tanh',
  ln: 'ln',
  log: 'log',
  exp: 'exp',
  min: 'min',
  max: 'max',
  det: 'det',
  lim: 'lim',
  sup: 'sup',
  inf: 'inf',
  arg: 'arg',
  // Spacing
  ',': ' ',
  ';': ' ',
  ':': ' ',
  '!': '',
  quad: '  ',
  qquad: '   ',
  ' ': ' ',
  '{': '{',
  '}': '}',
  '%': '%',
  '&': '&',
  '#': '#',
  '_': '_',
  '|': '‖',
};

const UNICODE_SUPER_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  'ⁿ': 'n',
};

const UNICODE_SUB_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
  'ᵢ': 'i',
  'ⱼ': 'j',
  'ₙ': 'n',
  'ₓ': 'x',
};

const ACCENT_MAP: Record<string, string> = {
  dot: '\u0307',
  ddot: '\u0308',
  bar: '\u0304',
  overline: '\u0304',
  hat: '\u0302',
  widehat: '\u0302',
  tilde: '\u0303',
  widetilde: '\u0303',
  vec: '\u20D7',
};

const TEXT_WRAPPERS = new Set([
  'text',
  'textrm',
  'textbf',
  'textit',
  'mathrm',
  'mathbf',
  'mathit',
  'mathsf',
  'mathtt',
  'boldsymbol',
  'bm',
  'operatorname',
  'mathbb',
  'mathcal',
]);

function nonEmptyMath(items: MathComponent[]): MathComponent[] {
  return items.length > 0 ? items : [new MathRun(' ')];
}

function preprocessEngineeringExpr(raw: string): string {
  let s = raw.trim();
  // Remove outer $ ... $ or $$ ... $$ if accidentally passed
  if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('$') && s.endsWith('$') && s.length > 2) {
    s = s.slice(1, -1).trim();
  }
  // Remove \displaystyle, \textstyle, \scriptstyle, \limits, \nolimits
  s = s.replace(/\\(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr)\b/g, '');
  // Convert Unicode superscripts (e.g. mm² -> mm^{2}, R³ -> R^{3})
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+/g, (match) => {
    const mapped = Array.from(match).map((ch) => UNICODE_SUPER_MAP[ch] ?? ch).join('');
    return `^{${mapped}}`;
  });
  // Convert Unicode subscripts (e.g. x₁ -> x_{1})
  s = s.replace(/[₀₁₂₃₄₅₆₇₈₉₊₋ᵢⱼₙₓ]+/g, (match) => {
    const mapped = Array.from(match).map((ch) => UNICODE_SUB_MAP[ch] ?? ch).join('');
    return `_{${mapped}}`;
  });
  // Normalize plain-text square root `√(expr)` or `√x` -> `\sqrt{expr}`
  // Handle nested parentheses in √(...)
  s = convertUnicodeSqrt(s);
  return s;
}

function convertUnicodeSqrt(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] === '√') {
      i++;
      while (i < input.length && input[i] === ' ') i++;
      if (i < input.length && input[i] === '(') {
        let depth = 0;
        const start = i + 1;
        let j = i;
        while (j < input.length) {
          if (input[j] === '(') depth++;
          else if (input[j] === ')') {
            depth--;
            if (depth === 0) break;
          }
          j++;
        }
        if (depth === 0 && j < input.length) {
          const inner = convertUnicodeSqrt(input.slice(start, j));
          out += `\\sqrt{${inner}}`;
          i = j + 1;
          continue;
        }
      }
      // Single token after √ (e.g. √f'_c, √2, √A_brg)
      let j = i;
      while (j < input.length && /[A-Za-z0-9_.'′α-ωΑ-Ω]/.test(input[j])) j++;
      if (j > i) {
        out += `\\sqrt{${input.slice(i, j)}}`;
        i = j;
      } else {
        out += '√';
      }
    } else {
      out += input[i++];
    }
  }
  return out;
}

class OmmlParser {
  private readonly src: string;
  private pos = 0;

  constructor(src: string) {
    this.src = src;
  }

  public parseAll(): MathComponent[] {
    return this.parseSequence(null);
  }

  private eof(): boolean {
    return this.pos >= this.src.length;
  }

  private peek(): string {
    return this.src[this.pos] ?? '';
  }

  private skipSpaces(): void {
    while (!this.eof() && /\s/.test(this.src[this.pos])) {
      this.pos++;
    }
  }

  private readBracedGroup(): string {
    this.skipSpaces();
    if (this.peek() !== '{') {
      return this.readSingleAtomRaw();
    }
    this.pos++; // consume '{'
    let depth = 1;
    const start = this.pos;
    while (!this.eof() && depth > 0) {
      const ch = this.src[this.pos];
      if (ch === '\\' && this.pos + 1 < this.src.length) {
        this.pos += 2;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      this.pos++;
    }
    return this.src.slice(start, depth === 0 ? this.pos - 1 : this.pos);
  }

  private readBracketGroup(): string | null {
    const saved = this.pos;
    this.skipSpaces();
    if (this.peek() !== '[') {
      this.pos = saved;
      return null;
    }
    this.pos++;
    let depth = 1;
    const start = this.pos;
    while (!this.eof() && depth > 0) {
      const ch = this.src[this.pos];
      if (ch === '[') depth++;
      else if (ch === ']') depth--;
      this.pos++;
    }
    return this.src.slice(start, depth === 0 ? this.pos - 1 : this.pos);
  }

  private readSingleAtomRaw(): string {
    this.skipSpaces();
    if (this.eof()) return '';
    if (this.peek() === '\\') {
      const start = this.pos;
      this.pos++;
      if (!this.eof() && /[A-Za-z]/.test(this.peek())) {
        while (!this.eof() && /[A-Za-z]/.test(this.peek())) this.pos++;
      } else if (!this.eof()) {
        this.pos++;
      }
      return this.src.slice(start, this.pos);
    }
    // Engineering subscript convenience: after `_`, allow multi-char identifiers like `S_DS`, `M_xx`, `f_ck`, `A_se,N`, `c_a1`, `h_ef`
    if (/[A-Za-z0-9]/.test(this.peek())) {
      const start = this.pos;
      while (!this.eof() && /[A-Za-z0-9,]/.test(this.peek())) {
        // Stop before trailing comma followed by space
        if (this.peek() === ',' && (this.pos + 1 >= this.src.length || /\s/.test(this.src[this.pos + 1]))) {
          break;
        }
        this.pos++;
      }
      return this.src.slice(start, this.pos);
    }
    return this.src[this.pos++];
  }

  private readCommandName(): string {
    this.pos++; // consume '\'
    if (this.eof()) return '';
    if (!/[A-Za-z]/.test(this.peek())) {
      return this.src[this.pos++];
    }
    const start = this.pos;
    while (!this.eof() && /[A-Za-z]/.test(this.peek())) {
      this.pos++;
    }
    return this.src.slice(start, this.pos);
  }

  private parseSubExpr(raw: string): MathComponent[] {
    if (!raw.trim()) return [new MathRun(' ')];
    return nonEmptyMath(new OmmlParser(raw).parseAll());
  }

  private parseSequence(stopToken: string | null): MathComponent[] {
    const out: MathComponent[] = [];
    while (!this.eof()) {
      if (stopToken === '}' && this.peek() === '}') {
        this.pos++;
        break;
      }
      if (stopToken === 'RIGHT' && this.src.startsWith('\\right', this.pos)) {
        this.pos += 6;
        this.skipSpaces();
        // consume delimiter token after \right
        if (!this.eof()) {
          if (this.peek() === '\\') {
            this.readCommandName();
          } else {
            this.pos++;
          }
        }
        break;
      }

      const item = this.parseNextAtom();
      if (!item) continue;

      // Check for trailing subscripts / superscripts on this atom
      const attached = this.attachScripts(item);
      out.push(attached);
    }
    return out;
  }

  private attachScripts(base: MathComponent): MathComponent {
    let sub: MathComponent[] | undefined;
    let sup: MathComponent[] | undefined;

    while (!this.eof()) {
      const saved = this.pos;
      // Only attach script if immediately following (or separated by single space before ^/_ only in LaTeX)
      const ch = this.peek();
      if (ch === '_' && !sub) {
        this.pos++;
        const raw = this.peek() === '{' ? this.readBracedGroup() : this.readSingleAtomRaw();
        sub = this.parseSubExpr(raw);
      } else if (ch === '^' && !sup) {
        this.pos++;
        const raw = this.peek() === '{' ? this.readBracedGroup() : this.readSingleAtomRaw();
        sup = this.parseSubExpr(raw);
      } else {
        this.pos = saved;
        break;
      }
    }

    if (sub && sup) {
      return new MathSubSuperScript({
        children: [base],
        subScript: nonEmptyMath(sub),
        superScript: nonEmptyMath(sup),
      });
    }
    if (sub) {
      return new MathSubScript({
        children: [base],
        subScript: nonEmptyMath(sub),
      });
    }
    if (sup) {
      return new MathSuperScript({
        children: [base],
        superScript: nonEmptyMath(sup),
      });
    }
    return base;
  }

  private parseNextAtom(): MathComponent | null {
    const ch = this.peek();

    // Braced group `{ ... }`
    if (ch === '{') {
      const raw = this.readBracedGroup();
      const children = this.parseSubExpr(raw);
      if (children.length === 1) return children[0];
      // Flatten by wrapping or pushing? Return via invisible round or first? Actually in OMML,
      // group `{a b}` as base of script only works if we wrap or return a single MathComponent.
      // Merge consecutive MathRuns if all are MathRun; otherwise wrap cleanly.
      if (children.every((c) => c instanceof MathRun)) {
        const text = raw.replace(/\s+/g, ' ').trim();
        return new MathRun(text || ' ');
      }
      return new MathRoundBrackets({ children });
    }

    // LaTeX command
    if (ch === '\\') {
      const cmd = this.readCommandName();
      if (!cmd) return null;

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const numRaw = this.readBracedGroup();
        const denRaw = this.readBracedGroup();
        return new MathFraction({
          numerator: this.parseSubExpr(numRaw),
          denominator: this.parseSubExpr(denRaw),
        });
      }

      if (cmd === 'sqrt') {
        const degRaw = this.readBracketGroup();
        const bodyRaw = this.readBracedGroup();
        return new MathRadical({
          children: this.parseSubExpr(bodyRaw),
          degree: degRaw ? this.parseSubExpr(degRaw) : undefined,
        });
      }

      if (cmd === 'sum' || cmd === 'int' || cmd === 'iint') {
        let sub: MathComponent[] | undefined;
        let sup: MathComponent[] | undefined;
        for (let k = 0; k < 2; k++) {
          this.skipSpaces();
          if (this.peek() === '_' && !sub) {
            this.pos++;
            sub = this.parseSubExpr(this.peek() === '{' ? this.readBracedGroup() : this.readSingleAtomRaw());
          } else if (this.peek() === '^' && !sup) {
            this.pos++;
            sup = this.parseSubExpr(this.peek() === '{' ? this.readBracedGroup() : this.readSingleAtomRaw());
          }
        }
        // Pull the immediately following atom (if any) as operand of sum/integral
        this.skipSpaces();
        const operand: MathComponent[] = [];
        if (!this.eof() && !['+', '-', '=', ',', ')', ']', '}'].includes(this.peek()) && !this.src.startsWith('\\right', this.pos)) {
          const next = this.parseNextAtom();
          if (next) operand.push(this.attachScripts(next));
        }
        const safeOp = nonEmptyMath(operand);
        if (cmd === 'sum') {
          return new MathSum({ children: safeOp, subScript: sub, superScript: sup });
        }
        return new MathIntegral({ children: safeOp, subScript: sub, superScript: sup });
      }

      if (cmd === 'left') {
        this.skipSpaces();
        let delim = '';
        if (this.peek() === '\\') {
          delim = this.readCommandName();
        } else if (!this.eof()) {
          delim = this.src[this.pos++];
        }
        const inner = nonEmptyMath(this.parseSequence('RIGHT'));
        if (delim === '[') return new MathSquareBrackets({ children: inner });
        if (delim === '{') return new MathCurlyBrackets({ children: inner });
        if (delim === '|') {
          return new MathRun(`|${extractPlainFallback(inner)}|`);
        }
        return new MathRoundBrackets({ children: inner });
      }

      if (TEXT_WRAPPERS.has(cmd)) {
        const inner = this.readBracedGroup();
        if (!inner) return null;
        // If inner has nested LaTeX commands (e.g. \mathbf{\Phi}), parse them
        if (inner.includes('\\') && cmd !== 'text' && cmd !== 'textrm') {
          const parsed = this.parseSubExpr(inner);
          if (parsed.length === 1) return parsed[0];
        }
        return new MathRun(inner);
      }

      if (ACCENT_MAP[cmd]) {
        const inner = this.readBracedGroup().trim();
        const combining = ACCENT_MAP[cmd];
        const clean = inner.replace(/^\\([a-zA-Z]+)$/, (_, sym: string) => LATEX_SYMBOLS[sym] ?? sym);
        return new MathRun(clean ? `${clean}${combining}` : ' ');
      }

      if (cmd === 'right') {
        // Unmatched \right — consume delimiter safely
        this.skipSpaces();
        if (!this.eof()) this.pos++;
        return null;
      }

      if (Object.prototype.hasOwnProperty.call(LATEX_SYMBOLS, cmd)) {
        const sym = LATEX_SYMBOLS[cmd];
        return sym ? new MathRun(sym) : null;
      }

      // Unknown LaTeX command -> render readable text without backslash
      return new MathRun(cmd);
    }

    // Parenthesized expression `( ... )` -> MathRoundBrackets ONLY when it's followed by `^` or `_`,
    // or contains a fraction/radical, otherwise clean bracket characters so long text stays natural.
    if (ch === '(') {
      const closeIdx = this.findMatchingDelimiter('(', ')');
      if (closeIdx !== -1) {
        const innerRaw = this.src.slice(this.pos + 1, closeIdx);
        const hasComplex = innerRaw.includes('\\frac') || innerRaw.includes('\\sqrt') || innerRaw.includes('^') || innerRaw.includes('_');
        const nextAfter = this.src[closeIdx + 1] ?? '';
        if (hasComplex || nextAfter === '^' || nextAfter === '_') {
          this.pos = closeIdx + 1;
          return new MathRoundBrackets({ children: this.parseSubExpr(innerRaw) });
        }
      }
      this.pos++;
      return new MathRun('(');
    }

    if (ch === '[') {
      const closeIdx = this.findMatchingDelimiter('[', ']');
      if (closeIdx !== -1) {
        const innerRaw = this.src.slice(this.pos + 1, closeIdx);
        const hasComplex = innerRaw.includes('\\frac') || innerRaw.includes('\\sqrt') || innerRaw.includes('^') || innerRaw.includes('_');
        const nextAfter = this.src[closeIdx + 1] ?? '';
        if (hasComplex || nextAfter === '^' || nextAfter === '_') {
          this.pos = closeIdx + 1;
          return new MathSquareBrackets({ children: this.parseSubExpr(innerRaw) });
        }
      }
      this.pos++;
      return new MathRun('[');
    }

    // Stray _ or ^ without a base
    if (ch === '_' || ch === '^') {
      this.pos++;
      return new MathRun(ch);
    }

    // Read a contiguous run of ordinary text/numbers/identifiers, stopping right before
    // the last identifier token if it's followed by `_` or `^` so scripts attach cleanly to the symbol!
    if (/[A-Za-zα-ωΑ-Ω]/.test(ch)) {
      const start = this.pos;
      while (!this.eof() && /[A-Za-z0-9'′α-ωΑ-Ω]/.test(this.peek())) {
        this.pos++;
      }
      return new MathRun(this.src.slice(start, this.pos));
    }

    if (/[0-9]/.test(ch)) {
      const start = this.pos;
      while (!this.eof() && /[0-9.,]/.test(this.peek())) {
        // Stop if comma is followed by space (list separator like `min(1.0, 2.0)`)
        if (this.peek() === ',' && (this.pos + 1 >= this.src.length || /\s/.test(this.src[this.pos + 1]))) {
          break;
        }
        this.pos++;
      }
      return new MathRun(this.src.slice(start, this.pos));
    }

    // Operators & whitespace chunk
    const start = this.pos;
    this.pos++;
    while (
      !this.eof() &&
      !/[A-Za-z0-9α-ωΑ-Ω\\{}_^()[\]]/.test(this.peek())
    ) {
      this.pos++;
    }
    const chunk = this.src.slice(start, this.pos);
    // Normalize ASCII operators to crisp math typography
    const pretty = chunk
      .replace(/<=/g, '≤')
      .replace(/>=/g, '≥')
      .replace(/!=/g, '≠')
      .replace(/->/g, '→')
      .replace(/=>/g, '⇒');
    return pretty ? new MathRun(pretty) : null;
  }

  private findMatchingDelimiter(open: string, close: string): number {
    let depth = 0;
    for (let i = this.pos; i < this.src.length; i++) {
      const c = this.src[i];
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === open) depth++;
      else if (c === close) {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }
}

function extractPlainFallback(components: MathComponent[]): string {
  // Lightweight safe fallback for rare vertical bar delimiters
  return components.map(() => '·').join('');
}

/**
 * Convert a LaTeX or engineering formula string into native Word OMML `MathComponent[]`.
 */
export function parseExpressionToMathComponents(expr: string): MathComponent[] {
  const cleaned = preprocessEngineeringExpr(expr);
  if (!cleaned) return [new MathRun(' ')];
  const parsed = new OmmlParser(cleaned).parseAll();
  return nonEmptyMath(parsed);
}

/**
 * Create a native Microsoft Word OMML Equation (`m:oMath`) from LaTeX or engineering formula text.
 */
export function createWordMath(expr: string): DocxMath {
  return new DocxMath({
    children: parseExpressionToMathComponents(expr),
  });
}

/**
 * Detect multi-row matrix / cases / aligned environments that read better in a structured block
 * than flattened inline OMML.
 */
function isComplexMultilineMatrix(expr: string): boolean {
  return /\\begin\{(bmatrix|pmatrix|matrix|vmatrix|cases|array|aligned)\}/.test(expr);
}

function cleanMatrixToReadableLines(latex: string): string[] {
  const s = latex
    .replace(/\\begin\{(bmatrix|pmatrix|matrix|vmatrix)\}/g, '[ ')
    .replace(/\\end\{(bmatrix|pmatrix|matrix|vmatrix)\}/g, ' ]')
    .replace(/\\begin\{(cases|aligned|array)\}(\{[^}]*\})?/g, '')
    .replace(/\\end\{(cases|aligned|array)\}/g, '')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathbf\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\boldsymbol\{([^}]*)\}/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\le/g, '≤')
    .replace(/\\ge/g, '≥')
    .replace(/\\approx/g, '≈')
    .replace(/\\pm/g, '±')
    .replace(/\\quad/g, '  ')
    .replace(/\\,/g, ' ')
    .replace(/&/g, '  ');
  return s
    .split(/\\\\|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Build a Paragraph containing a native Word OMML equation (and optional leading CJK label
 * separated outside the math run for crisp Microsoft JhengHei typography).
 */
export function buildMathLineParagraph(
  expr: string,
  options?: {
    prefixLabel?: string;
    prefixColor?: string;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spacingBefore?: number;
    spacingAfter?: number;
    indentLeft?: number;
  },
): Paragraph {
  const trimmed = expr.trim();
  const children: Array<TextRun | DocxMath> = [];

  if (options?.prefixLabel) {
    children.push(
      new TextRun({
        text: options.prefixLabel,
        font: ENG_FONT_CJK,
        size: 17,
        bold: true,
        color: options.prefixColor ?? ENG_COLOR.slate600,
      }),
    );
  }

  // If the expression starts with a short CJK prefix like `控制條件：` or `剪力檢核：`, keep CJK outside OMML
  const cjkPrefixMatch = trimmed.match(/^([\u4e00-\u9fff\u3000-\u303f（）()A-Za-z0-9\s]{1,22}[：:])\s*(.+)$/);
  if (cjkPrefixMatch && /[\u4e00-\u9fff]/.test(cjkPrefixMatch[1])) {
    children.push(
      new TextRun({
        text: `${cjkPrefixMatch[1]} `,
        font: ENG_FONT_CJK,
        size: 18,
        bold: true,
        color: ENG_COLOR.slate700,
      }),
    );
    children.push(createWordMath(cjkPrefixMatch[2]));
  } else {
    children.push(createWordMath(trimmed));
  }

  return new Paragraph({
    alignment: options?.alignment ?? AlignmentType.LEFT,
    indent: options?.indentLeft ? { left: options.indentLeft } : undefined,
    spacing: {
      before: options?.spacingBefore ?? 40,
      after: options?.spacingAfter ?? 40,
      line: 300,
    },
    children,
  });
}

// ============================================================================
// Engineering Document Layout: Section Properties, Running Header & Footer
// ============================================================================

export function buildEngineeringSectionProps(options?: {
  marginTwip?: number;
  titlePage?: boolean;
}): ISectionPropertiesOptions {
  const m = options?.marginTwip ?? 1134; // 20mm margins on A4
  return {
    titlePage: options?.titlePage ?? true,
    page: {
      size: {
        width: 11906, // A4 210mm
        height: 16838, // A4 297mm
      },
      margin: {
        top: m,
        right: m,
        bottom: m,
        left: m,
        header: 560,
        footer: 560,
      },
    },
  };
}

export function buildEngineeringHeader(leftTitle: string, rightSubtitle: string): Header {
  return new Header({
    children: [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          left: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          right: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          bottom: { style: BorderStyle.SINGLE, size: 8, color: ENG_COLOR.navyMid },
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 62, type: WidthType.PERCENTAGE },
                margins: { top: 0, bottom: 80, left: 0, right: 80 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: leftTitle,
                        font: ENG_FONT_CJK,
                        size: 16,
                        bold: true,
                        color: ENG_COLOR.navy,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 38, type: WidthType.PERCENTAGE },
                margins: { top: 0, bottom: 80, left: 80, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [
                      new TextRun({
                        text: rightSubtitle,
                        font: ENG_FONT_CJK,
                        size: 15,
                        color: ENG_COLOR.slate500,
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

export function buildEngineeringFooter(leftText: string): Footer {
  return new Footer({
    children: [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          bottom: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          left: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          right: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
          top: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 70, type: WidthType.PERCENTAGE },
                margins: { top: 80, bottom: 0, left: 0, right: 80 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: leftText,
                        font: ENG_FONT_CJK,
                        size: 15,
                        color: ENG_COLOR.slate500,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 30, type: WidthType.PERCENTAGE },
                margins: { top: 80, bottom: 0, left: 80, right: 0 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [
                      new TextRun({ text: '第 ', font: ENG_FONT_CJK, size: 15, color: ENG_COLOR.slate600 }),
                      new TextRun({ children: [PageNumber.CURRENT], font: ENG_FONT_LATIN, size: 15, bold: true, color: ENG_COLOR.navy }),
                      new TextRun({ text: ' 頁 / 共 ', font: ENG_FONT_CJK, size: 15, color: ENG_COLOR.slate600 }),
                      new TextRun({ children: [PageNumber.TOTAL_PAGES], font: ENG_FONT_LATIN, size: 15, bold: true, color: ENG_COLOR.navy }),
                      new TextRun({ text: ' 頁', font: ENG_FONT_CJK, size: 15, color: ENG_COLOR.slate600 }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

// ============================================================================
// Formal Full-Page A4 Engineering Cover Sheet
// ============================================================================

export interface CoverKpiItem {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'navy' | 'pass' | 'fail' | 'warn' | 'sky';
}

export interface CoverMetaPair {
  label: string;
  value: string;
}

export interface EngineeringCoverConfig {
  /** Top discipline classification tag, e.g. "STRUCTURAL CALCULATION BOOK · 結構計算書" */
  classificationBadge?: string;
  /** Document serial/code, e.g. "DOC-ST-2026-001" */
  documentCode: string;
  /** Large primary Chinese report title */
  title: string;
  /** English technical subtitle */
  subtitle: string;
  /** Design code standard line, e.g. "AISC 360-22 / ACI 318-19 / 台灣鋼結構極限設計法" */
  designCode: string;
  /** Project / Member name */
  projectName: string;
  /** Overall check status */
  overallStatus?: 'PASS' | 'NG' | 'INFO';
  /** Custom overall status text */
  overallStatusText?: string;
  /** Generation date string */
  dateStr?: string;
  /** Document control metadata pairs (rendered 2 pairs per row) */
  metadata: CoverMetaPair[];
  /** 3–4 Executive KPI cards */
  kpis: CoverKpiItem[];
  /** Chapter & figure scope overview */
  chapters: Array<{ no: string; title: string; detail?: string }>;
  /** Optional list of embedded figures */
  figures?: string[];
  /** Optional engineering disclaimer at cover bottom */
  disclaimer?: string;
}

function getTonePalette(tone?: CoverKpiItem['tone']): { accent: string; bg: string; text: string } {
  switch (tone) {
    case 'pass':
      return { accent: ENG_COLOR.pass, bg: ENG_COLOR.passBg, text: ENG_COLOR.pass };
    case 'fail':
      return { accent: ENG_COLOR.fail, bg: ENG_COLOR.failBg, text: ENG_COLOR.fail };
    case 'warn':
      return { accent: ENG_COLOR.warn, bg: ENG_COLOR.warnBg, text: ENG_COLOR.warn };
    case 'sky':
      return { accent: ENG_COLOR.sky, bg: ENG_COLOR.skyLight, text: ENG_COLOR.skyDark };
    default:
      return { accent: ENG_COLOR.navy, bg: ENG_COLOR.slate50, text: ENG_COLOR.navy };
  }
}

export function buildEngineeringCoverPage(config: EngineeringCoverConfig): Array<Paragraph | Table> {
  const dateStr = config.dateStr ?? new Date().toISOString().slice(0, 10);
  const badge = config.classificationBadge ?? 'STRUCTURAL ENGINEERING CALCULATION BOOK · 結構計算書';
  const out: Array<Paragraph | Table> = [];

  // 1. Top Architectural Navy/Cyan Header Strip
  out.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.navy },
        left: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.navy },
        right: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.navy },
        insideHorizontal: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.navy },
        insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.navy },
        bottom: { style: BorderStyle.SINGLE, size: 24, color: ENG_COLOR.sky },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 68, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.navy },
              margins: { top: 180, bottom: 180, left: 220, right: 120 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: badge,
                      font: ENG_FONT_CJK,
                      size: 17,
                      bold: true,
                      color: '38BDF8',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 32, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.navy },
              margins: { top: 180, bottom: 180, left: 120, right: 220 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({
                      text: `${config.documentCode}  |  ${dateStr}`,
                      font: ENG_FONT_MONO,
                      size: 16,
                      color: 'E2E8F0',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  );

  // 2. Hero Title Block with Left Accent Rule
  out.push(new Paragraph({ spacing: { before: 280, after: 0 } }));
  out.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate200 },
        right: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
        left: { style: BorderStyle.SINGLE, size: 36, color: ENG_COLOR.navyMid },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              margins: { top: 100, bottom: 180, left: 240, right: 120 },
              children: [
                new Paragraph({
                  spacing: { after: 80 },
                  children: [
                    new TextRun({
                      text: config.projectName,
                      font: ENG_FONT_CJK,
                      size: 22,
                      bold: true,
                      color: ENG_COLOR.skyDark,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 100 },
                  children: [
                    new TextRun({
                      text: config.title,
                      font: ENG_FONT_CJK,
                      size: 46, // 23pt large title
                      bold: true,
                      color: ENG_COLOR.navy,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 100 },
                  children: [
                    new TextRun({
                      text: config.subtitle,
                      font: ENG_FONT_LATIN,
                      size: 21,
                      color: ENG_COLOR.slate600,
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: '依據規範：',
                      font: ENG_FONT_CJK,
                      size: 18,
                      bold: true,
                      color: ENG_COLOR.slate700,
                    }),
                    new TextRun({
                      text: config.designCode,
                      font: ENG_FONT_CJK,
                      size: 18,
                      color: ENG_COLOR.navyMid,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  );

  // 3. Executive KPI Summary Strip (3–4 Equal Columns)
  const kpiItems = config.kpis.slice(0, 4);
  if (kpiItems.length > 0) {
    const colPct = Math.floor(100 / kpiItems.length);
    out.push(new Paragraph({ spacing: { before: 220, after: 60 }, children: [
      new TextRun({
        text: 'EXECUTIVE SUMMARY  ·  設計檢核摘要',
        font: ENG_FONT_CJK,
        size: 17,
        bold: true,
        color: ENG_COLOR.slate600,
      }),
    ] }));
    out.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate200 },
          bottom: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate200 },
          left: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate200 },
          right: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate200 },
          insideVertical: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate200 },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
        },
        rows: [
          new TableRow({
            cantSplit: true,
            children: kpiItems.map((k) => {
              const pal = getTonePalette(k.tone);
              return new TableCell({
                width: { size: colPct, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, fill: pal.bg },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 18, color: pal.accent },
                },
                margins: { top: 120, bottom: 120, left: 120, right: 120 },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    spacing: { after: 40 },
                    children: [
                      new TextRun({
                        text: k.label,
                        font: ENG_FONT_CJK,
                        size: 15,
                        bold: true,
                        color: ENG_COLOR.slate600,
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: k.subtext ? 30 : 0 },
                    children: [
                      new TextRun({
                        text: k.value,
                        font: ENG_FONT_CJK,
                        size: 24,
                        bold: true,
                        color: pal.text,
                      }),
                    ],
                  }),
                  ...(k.subtext
                    ? [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: k.subtext,
                              font: ENG_FONT_CJK,
                              size: 14,
                              color: ENG_COLOR.slate500,
                            }),
                          ],
                        }),
                      ]
                    : []),
                ],
              });
            }),
          }),
        ],
      }),
    );
  }

  // 4. Document Control & Project Metadata Table (4 columns: Label | Value | Label | Value)
  const metaPairs: CoverMetaPair[] = [
    ...config.metadata,
    ...(config.overallStatus
      ? [
          {
            label: '綜合檢核結論',
            value:
              config.overallStatusText ??
              (config.overallStatus === 'PASS'
                ? '✓ 符合規範要求 (OK / PASS)'
                : config.overallStatus === 'NG'
                  ? '✗ 未達規範要求 (NG — 需修正斷面或參數)'
                  : '分析完成 (INFORMATIONAL)'),
          },
        ]
      : []),
  ];
  if (metaPairs.length % 2 === 1) {
    metaPairs.push({ label: '計算書日期', value: dateStr });
  }
  const metaRows: TableRow[] = [];
  for (let i = 0; i < metaPairs.length; i += 2) {
    const a = metaPairs[i];
    const b = metaPairs[i + 1];
    metaRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 19, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate100 },
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: a.label, font: ENG_FONT_CJK, size: 17, bold: true, color: ENG_COLOR.slate700 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 31, type: WidthType.PERCENTAGE },
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: a.value, font: ENG_FONT_CJK, size: 17, color: ENG_COLOR.navy })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 19, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate100 },
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: b.label, font: ENG_FONT_CJK, size: 17, bold: true, color: ENG_COLOR.slate700 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 31, type: WidthType.PERCENTAGE },
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: b.value,
                    font: ENG_FONT_CJK,
                    size: 17,
                    bold: b.label === '綜合檢核結論',
                    color:
                      b.label === '綜合檢核結論'
                        ? config.overallStatus === 'PASS'
                          ? ENG_COLOR.pass
                          : config.overallStatus === 'NG'
                            ? ENG_COLOR.fail
                            : ENG_COLOR.skyDark
                        : ENG_COLOR.navy,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    );
  }

  out.push(new Paragraph({ spacing: { before: 220, after: 60 }, children: [
    new TextRun({
      text: 'DOCUMENT CONTROL  ·  工程文件管制資訊',
      font: ENG_FONT_CJK,
      size: 17,
      bold: true,
      color: ENG_COLOR.slate600,
    }),
  ] }));
  out.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 8, color: ENG_COLOR.navyMid },
        bottom: { style: BorderStyle.SINGLE, size: 8, color: ENG_COLOR.navyMid },
        left: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
        right: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
      },
      rows: metaRows,
    }),
  );

  // 5. Chapter Outline & Embedded Figures Directory
  if (config.chapters.length > 0) {
    out.push(new Paragraph({ spacing: { before: 220, after: 60 }, children: [
      new TextRun({
        text: 'TABLE OF CONTENTS  ·  計算書章節與附圖目錄',
        font: ENG_FONT_CJK,
        size: 17,
        bold: true,
        color: ENG_COLOR.slate600,
      }),
    ] }));

    const tocRows: TableRow[] = config.chapters.map((ch, idx) =>
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 14, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? ENG_COLOR.slate50 : ENG_COLOR.white },
            margins: { top: 55, bottom: 55, left: 100, right: 80 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: ch.no, font: ENG_FONT_MONO, size: 16, bold: true, color: ENG_COLOR.skyDark })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 44, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? ENG_COLOR.slate50 : ENG_COLOR.white },
            margins: { top: 55, bottom: 55, left: 80, right: 80 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: ch.title, font: ENG_FONT_CJK, size: 16, bold: true, color: ENG_COLOR.navy })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 42, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? ENG_COLOR.slate50 : ENG_COLOR.white },
            margins: { top: 55, bottom: 55, left: 80, right: 100 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: ch.detail ?? '', font: ENG_FONT_CJK, size: 15, color: ENG_COLOR.slate600 })],
              }),
            ],
          }),
        ],
      }),
    );

    if (config.figures && config.figures.length > 0) {
      tocRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              columnSpan: 3,
              shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.skyLight },
              margins: { top: 65, bottom: 65, left: 100, right: 100 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: '內嵌高解析工程圖表：', font: ENG_FONT_CJK, size: 15, bold: true, color: ENG_COLOR.skyDark }),
                    new TextRun({ text: config.figures.join('  ｜  '), font: ENG_FONT_CJK, size: 15, color: ENG_COLOR.navy }),
                  ],
                }),
              ],
            }),
          ],
        }),
      );
    }

    out.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
          bottom: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
          left: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
          right: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
        },
        rows: tocRows,
      }),
    );
  }

  // 6. Formal Engineering Sign-off / Wet-Stamp Table
  out.push(new Paragraph({ spacing: { before: 260, after: 60 }, children: [
    new TextRun({
      text: 'ENGINEERING APPROVAL  ·  計算書審查與技師簽證欄',
      font: ENG_FONT_CJK,
      size: 17,
      bold: true,
      color: ENG_COLOR.slate600,
    }),
  ] }));

  const signHeaders = ['計算／設計 (Prepared)', '複核／校對 (Checked)', '結構技師簽證 (PE Stamp)', '核定日期 (Date)'];
  out.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 8, color: ENG_COLOR.navy },
        bottom: { style: BorderStyle.SINGLE, size: 8, color: ENG_COLOR.navy },
        left: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        right: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
        insideVertical: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
      },
      rows: [
        new TableRow({
          cantSplit: true,
          children: signHeaders.map(
            (h) =>
              new TableCell({
                width: { size: 25, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate100 },
                margins: { top: 70, bottom: 70, left: 80, right: 80 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: h, font: ENG_FONT_CJK, size: 15, bold: true, color: ENG_COLOR.navy })],
                  }),
                ],
              }),
          ),
        }),
        new TableRow({
          cantSplit: true,
          children: [0, 1, 2, 3].map(
            (idx) =>
              new TableCell({
                width: { size: 25, type: WidthType.PERCENTAGE },
                margins: { top: 260, bottom: 260, left: 80, right: 80 },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: idx === 3 ? dateStr : ' ',
                        font: idx === 3 ? ENG_FONT_MONO : ENG_FONT_CJK,
                        size: 16,
                        color: ENG_COLOR.slate500,
                      }),
                    ],
                  }),
                ],
              }),
          ),
        }),
      ],
    }),
  );

  // 7. Bottom Engineering Notice + Page Break
  out.push(
    new Paragraph({
      spacing: { before: 140, after: 0 },
      children: [
        new TextRun({
          text:
            config.disclaimer ??
            '註：本結構計算書包含詳細公式推導、數值代入過程與高解析工程圖表，採用原生 Word 數學方程式 (OMML) 編排，供執業結構技師審核、簽證與歸檔使用。',
          font: ENG_FONT_CJK,
          size: 14,
          italics: true,
          color: ENG_COLOR.slate500,
        }),
      ],
    }),
  );
  out.push(new Paragraph({ children: [new PageBreak()] }));

  return out;
}

// ============================================================================
// Structured Engineering Formula Derivation Card (with Native Word OMML Math)
// ============================================================================

export interface FormulaDerivationSpec {
  /** Optional step badge, e.g. "STEP 1" or "檢核 1" */
  stepBadge?: string;
  /** Derivation step title */
  title: string;
  /** Optional code citation, e.g. "AISC 360-22 §F2" */
  codeRef?: string;
  /** Optional equation number shown on the right, e.g. "(2-1)" */
  eqNo?: string;
  /** Symbolic formula (LaTeX or engineering notation) rendered as native Word OMML */
  formula?: string;
  /** Numerical substitution formula rendered as native Word OMML */
  substitution?: string;
  /** Highlighted result / conclusion line */
  result?: string;
  /** Optional engineering note / comment */
  note?: string;
  /** Optional check status */
  pass?: boolean;
}

export function buildFormulaDerivationCard(spec: FormulaDerivationSpec): Table {
  const accent =
    spec.pass === true
      ? ENG_COLOR.pass
      : spec.pass === false
        ? ENG_COLOR.fail
        : ENG_COLOR.skyDark;

  const rows: TableRow[] = [];

  // Header row
  const headerRuns: TextRun[] = [];
  if (spec.stepBadge) {
    headerRuns.push(
      new TextRun({
        text: `[${spec.stepBadge}] `,
        font: ENG_FONT_MONO,
        size: 17,
        bold: true,
        color: accent,
      }),
    );
  }
  headerRuns.push(
    new TextRun({
      text: spec.title,
      font: ENG_FONT_CJK,
      size: 18,
      bold: true,
      color: ENG_COLOR.navy,
    }),
  );

  const rightRuns: TextRun[] = [];
  if (spec.codeRef) {
    rightRuns.push(
      new TextRun({
        text: spec.codeRef,
        font: ENG_FONT_CJK,
        size: 15,
        color: ENG_COLOR.slate600,
      }),
    );
  }
  if (spec.pass !== undefined) {
    rightRuns.push(
      new TextRun({
        text: `${spec.codeRef ? '   ' : ''}${spec.pass ? '✓ OK' : '✗ NG'}`,
        font: ENG_FONT_CJK,
        size: 16,
        bold: true,
        color: spec.pass ? ENG_COLOR.pass : ENG_COLOR.fail,
      }),
    );
  }

  rows.push(
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: 70, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate100 },
          margins: { top: 75, bottom: 75, left: 130, right: 80 },
          children: [new Paragraph({ children: headerRuns })],
        }),
        new TableCell({
          width: { size: 30, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate100 },
          margins: { top: 75, bottom: 75, left: 60, right: 120 },
          children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: rightRuns })],
        }),
      ],
    }),
  );

  // Formula row (Native Word OMML Math)
  if (spec.formula && spec.formula.trim()) {
    const formulaLines = isComplexMultilineMatrix(spec.formula)
      ? cleanMatrixToReadableLines(spec.formula)
      : spec.formula.split(/\n|\\\\/).map((l) => l.trim()).filter(Boolean);

    const formulaParas = formulaLines.map((line, idx) =>
      isComplexMultilineMatrix(spec.formula!)
        ? new Paragraph({
            spacing: { before: 30, after: 30 },
            children: [
              new TextRun({
                text: idx === 0 ? `公式： ${line}` : `       ${line}`,
                font: ENG_FONT_MONO,
                size: 17,
                color: ENG_COLOR.navy,
              }),
            ],
          })
        : buildMathLineParagraph(line, {
            prefixLabel: idx === 0 ? '理論公式： ' : '          ',
            prefixColor: ENG_COLOR.skyDark,
            spacingBefore: 35,
            spacingAfter: 35,
          }),
    );

    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: spec.eqNo ? 86 : 100, type: WidthType.PERCENTAGE },
            columnSpan: spec.eqNo ? 1 : 2,
            shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.white },
            margins: { top: 65, bottom: 65, left: 130, right: 100 },
            children: formulaParas,
          }),
          ...(spec.eqNo
            ? [
                new TableCell({
                  width: { size: 14, type: WidthType.PERCENTAGE },
                  shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.white },
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 65, bottom: 65, left: 40, right: 110 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: spec.eqNo,
                          font: ENG_FONT_MONO,
                          size: 16,
                          color: ENG_COLOR.slate500,
                        }),
                      ],
                    }),
                  ],
                }),
              ]
            : []),
        ],
      }),
    );
  }

  // Numerical substitution row (Native Word OMML Math)
  if (spec.substitution && spec.substitution.trim()) {
    const subLines = spec.substitution.split(/\n/).map((l) => l.trim()).filter(Boolean);
    const subParas = subLines.map((line, idx) =>
      buildMathLineParagraph(line, {
        prefixLabel: idx === 0 ? '數值代入： ' : '          ',
        prefixColor: ENG_COLOR.slate600,
        spacingBefore: 30,
        spacingAfter: 30,
      }),
    );

    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 2,
            shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate50 },
            margins: { top: 60, bottom: 60, left: 130, right: 120 },
            children: subParas,
          }),
        ],
      }),
    );
  }

  // Result & note row
  if (spec.result || spec.note) {
    const resFill =
      spec.pass === true
        ? ENG_COLOR.passBg
        : spec.pass === false
          ? ENG_COLOR.failBg
          : ENG_COLOR.slate50;
    const resColor =
      spec.pass === true
        ? ENG_COLOR.pass
        : spec.pass === false
          ? ENG_COLOR.fail
          : ENG_COLOR.navy;

    const resultParas: Paragraph[] = [];
    if (spec.result) {
      resultParas.push(
        new Paragraph({
          spacing: { before: 20, after: spec.note ? 40 : 20 },
          children: [
            new TextRun({
              text: '檢核結果：',
              font: ENG_FONT_CJK,
              size: 17,
              bold: true,
              color: ENG_COLOR.slate700,
            }),
            new TextRun({
              text: spec.result,
              font: ENG_FONT_CJK,
              size: 18,
              bold: true,
              color: resColor,
            }),
          ],
        }),
      );
    }
    if (spec.note) {
      resultParas.push(
        new Paragraph({
          spacing: { before: 10, after: 10 },
          children: [
            new TextRun({
              text: `說明：${spec.note}`,
              font: ENG_FONT_CJK,
              size: 15,
              italics: true,
              color: ENG_COLOR.slate600,
            }),
          ],
        }),
      );
    }

    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 2,
            shading: { type: ShadingType.CLEAR, fill: resFill },
            margins: { top: 65, bottom: 65, left: 130, right: 120 },
            children: resultParas,
          }),
        ],
      }),
    );
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
      right: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
      left: { style: BorderStyle.SINGLE, size: 24, color: accent },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
    },
    rows,
  });
}

// ============================================================================
// Standalone Display Equation Block (Centered OMML + Right Equation Number)
// ============================================================================

export function buildStandaloneEquationBlock(
  expr: string,
  options?: {
    label?: string;
    eqNo?: string;
    accentColor?: string;
  },
): Table {
  const accent = options?.accentColor ?? ENG_COLOR.skyDark;
  const isMatrix = isComplexMultilineMatrix(expr);
  const bodyParas: Paragraph[] = [];

  if (options?.label) {
    bodyParas.push(
      new Paragraph({
        spacing: { before: 0, after: 40 },
        children: [
          new TextRun({
            text: options.label,
            font: ENG_FONT_CJK,
            size: 16,
            bold: true,
            color: accent,
          }),
        ],
      }),
    );
  }

  if (isMatrix) {
    const lines = cleanMatrixToReadableLines(expr);
    for (const line of lines) {
      bodyParas.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 20, after: 20 },
          children: [
            new TextRun({
              text: line,
              font: ENG_FONT_MONO,
              size: 17,
              color: ENG_COLOR.navy,
            }),
          ],
        }),
      );
    }
  } else {
    const lines = expr.split(/\n|\\\\/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      bodyParas.push(
        buildMathLineParagraph(line, {
          alignment: AlignmentType.CENTER,
          spacingBefore: 30,
          spacingAfter: 30,
        }),
      );
    }
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
      right: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
      left: { style: BorderStyle.SINGLE, size: 18, color: accent },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: options?.eqNo ? 88 : 100, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate50 },
            margins: { top: 80, bottom: 80, left: 140, right: 100 },
            children: bodyParas,
          }),
          ...(options?.eqNo
            ? [
                new TableCell({
                  width: { size: 12, type: WidthType.PERCENTAGE },
                  shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate50 },
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 80, bottom: 80, left: 40, right: 110 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: options.eqNo,
                          font: ENG_FONT_MONO,
                          size: 16,
                          color: ENG_COLOR.slate500,
                        }),
                      ],
                    }),
                  ],
                }),
              ]
            : []),
        ],
      }),
    ],
  });
}

// ============================================================================
// High-DPI Bordered Engineering Figure Frame
// ============================================================================

export function buildEngineeringFigureFrame(
  asset: Pick<HiResImageAsset, 'bytes' | 'width' | 'height'> | null,
  caption: string,
  subtitle?: string,
  maxWidthPx = 560,
): Array<Paragraph | Table> {
  if (!asset) return [];
  const scale = asset.width > maxWidthPx ? maxWidthPx / asset.width : 1;
  const w = Math.round(asset.width * scale);
  const h = Math.round(asset.height * scale);

  return [
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        left: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        right: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.slate300 },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
        insideVertical: { style: BorderStyle.NONE, size: 0, color: ENG_COLOR.white },
      },
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.white },
              margins: { top: 100, bottom: 80, left: 100, right: 100 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  keepNext: true,
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: asset.bytes,
                      transformation: { width: w, height: h },
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: ENG_COLOR.slate50 },
              margins: { top: 65, bottom: 65, left: 120, right: 120 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: caption,
                      font: ENG_FONT_CJK,
                      size: 16,
                      bold: true,
                      color: ENG_COLOR.navy,
                    }),
                  ],
                }),
                ...(subtitle
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { before: 20 },
                        children: [
                          new TextRun({
                            text: subtitle,
                            font: ENG_FONT_CJK,
                            size: 14,
                            color: ENG_COLOR.slate500,
                          }),
                        ],
                      }),
                    ]
                  : []),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { before: 0, after: 140 } }),
  ];
}

// ============================================================================
// Chapter & Section Headings
// ============================================================================

export function buildChapterHeading(title: string, pageBreakBefore = false): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    pageBreakBefore,
    keepNext: true,
    spacing: { before: pageBreakBefore ? 60 : 280, after: 120 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 12, color: ENG_COLOR.navyMid },
    },
    children: [
      new TextRun({
        text: title,
        font: ENG_FONT_CJK,
        size: 26,
        bold: true,
        color: ENG_COLOR.navy,
      }),
    ],
  });
}

export function buildSubHeading(title: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    keepNext: true,
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({
        text: title,
        font: ENG_FONT_CJK,
        size: 21,
        bold: true,
        color: ENG_COLOR.skyDark,
      }),
    ],
  });
}

export function buildSpacerParagraph(after = 100): Paragraph {
  return new Paragraph({ spacing: { before: 0, after } });
}
