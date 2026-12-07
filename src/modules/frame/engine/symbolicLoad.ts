import type {
  FrameModel,
  MemberLoad,
  MemberResult,
  NodalLoad,
  NodeResult,
  SymbolicAnalysisResult,
  SymbolicBasisSummary,
  SymbolicLinearExpr,
  SymbolicMemberResult,
  SymbolicNodeResult,
} from '../types/frame';
import { solveFrameDSM } from './femEngine';
import { evalPiecewise, fmtNum } from './matrixMath';

export interface ParsedSymbolicLoad {
  /** Constant numeric part (e.g. 10 in "2P + 10") */
  constant: number;
  /** Symbol name -> coefficient (e.g. { P: 2, w: -1 }) */
  coeffs: Record<string, number>;
  /** Trimmed original expression */
  raw: string;
  /** True if at least one non-zero symbolic term is present */
  isSymbolic: boolean;
  /** True if expression syntax is valid */
  valid: boolean;
  /** Evaluated numeric value at given previewValues (default 1 per symbol) */
  numericValue: number;
}

const ZERO_TOL = 1e-9;

/**
 * Parse a numeric or linear symbolic load expression such as:
 * "20", "-15.5", "P", "-P", "2P", "0.5w", "3/2 P", "P/2", "2P - w + 10", "1.5*P1"
 */
export function parseSymbolicLoad(
  input: string | number | undefined | null,
  previewValues?: Record<string, number>
): ParsedSymbolicLoad {
  if (typeof input === 'number') {
    const val = Number.isFinite(input) ? input : 0;
    return {
      constant: val,
      coeffs: {},
      raw: String(val),
      isSymbolic: false,
      valid: true,
      numericValue: val,
    };
  }

  const raw = (input ?? '').trim();
  if (!raw) {
    return {
      constant: 0,
      coeffs: {},
      raw: '',
      isSymbolic: false,
      valid: true,
      numericValue: 0,
    };
  }

  // Fast path: plain number
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(raw)) {
    const val = Number(raw);
    if (Number.isFinite(val)) {
      return {
        constant: val,
        coeffs: {},
        raw,
        isSymbolic: false,
        valid: true,
        numericValue: val,
      };
    }
  }

  // Normalize whitespace and unicode minus/multiplication signs
  const normalized = raw
    .replace(/[−–—]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/\s+/g, '');

  // Split into additive signed terms: e.g. "2P-0.5w+10" -> ["2P", "-0.5w", "+10"]
  // Make sure we don't split scientific notation exponents like 1e-3
  const terms: string[] = [];
  let start = 0;
  for (let i = 1; i < normalized.length; i++) {
    const ch = normalized[i];
    if ((ch === '+' || ch === '-') && normalized[i - 1] !== 'e' && normalized[i - 1] !== 'E' && normalized[i - 1] !== '(' && normalized[i - 1] !== '*' && normalized[i - 1] !== '/') {
      terms.push(normalized.slice(start, i));
      start = i;
    }
  }
  terms.push(normalized.slice(start));

  let constant = 0;
  const coeffs: Record<string, number> = {};

  for (const rawTerm of terms) {
    if (!rawTerm) return invalidResult(raw);

    let term = rawTerm;
    let sign = 1;
    if (term.startsWith('+')) {
      term = term.slice(1);
    } else if (term.startsWith('-')) {
      sign = -1;
      term = term.slice(1);
    }
    if (!term) return invalidResult(raw);

    // Strip wrapping parentheses around coefficient like "(1/2)P" -> "1/2*P"
    term = term.replace(/^\(([^()]+)\)\*?([A-Za-z][0-9]?)$/, '$1*$2');
    term = term.replace(/^\(([^()]+)\)$/, '$1');

    // Pattern 1: Pure number or numeric fraction "3/2"
    const pureFracMatch = term.match(/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/);
    if (pureFracMatch) {
      const num = Number(pureFracMatch[1]);
      const den = pureFracMatch[2] ? Number(pureFracMatch[2]) : 1;
      if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) {
        return invalidResult(raw);
      }
      constant += (sign * num) / den;
      continue;
    }

    // Pattern 2: [coeff [*]] Symbol [/ den]
    // Examples: "P", "2P", "2*P", "1.5P1", "3/2P", "3/2*P", "P/2", "2P/3", "2*P/3"
    const symMatch = term.match(
      /^(?:(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?\*?)?([A-Za-z][0-9]?)(?:\/(\d+(?:\.\d+)?))?$/
    );
    if (!symMatch) {
      return invalidResult(raw);
    }

    const coeffNum = symMatch[1] ? Number(symMatch[1]) : 1;
    const coeffDen = symMatch[2] ? Number(symMatch[2]) : 1;
    const sym = symMatch[3];
    const postDen = symMatch[4] ? Number(symMatch[4]) : 1;

    if (
      !Number.isFinite(coeffNum) ||
      !Number.isFinite(coeffDen) ||
      !Number.isFinite(postDen) ||
      coeffDen === 0 ||
      postDen === 0
    ) {
      return invalidResult(raw);
    }

    const totalCoeff = (sign * coeffNum) / (coeffDen * postDen);
    coeffs[sym] = (coeffs[sym] ?? 0) + totalCoeff;
  }

  // Clean near-zero entries
  for (const key of Object.keys(coeffs)) {
    if (Math.abs(coeffs[key]) < ZERO_TOL) {
      delete coeffs[key];
    }
  }
  if (Math.abs(constant) < ZERO_TOL) constant = 0;

  const isSymbolic = Object.keys(coeffs).length > 0;
  const numericValue = evaluateSymbolic(constant, coeffs, previewValues);

  return {
    constant,
    coeffs,
    raw,
    isSymbolic,
    valid: true,
    numericValue,
  };
}

function invalidResult(raw: string): ParsedSymbolicLoad {
  return {
    constant: 0,
    coeffs: {},
    raw,
    isSymbolic: false,
    valid: false,
    numericValue: 0,
  };
}

export function evaluateSymbolic(
  constant: number,
  coeffs: Record<string, number>,
  previewValues?: Record<string, number>
): number {
  let sum = constant;
  for (const [sym, c] of Object.entries(coeffs)) {
    const v = previewValues?.[sym] ?? 1;
    sum += c * v;
  }
  return Math.abs(sum) < ZERO_TOL ? 0 : sum;
}

/**
 * Find a clean rational approximation num/den for a floating-point number
 * using continued fractions. Returns null if no clean fraction exists within
 * maxDen and tol.
 */
export function approxFraction(
  value: number,
  maxDen = 256,
  tol = 1e-6
): { num: number; den: number } | null {
  if (!Number.isFinite(value)) return null;
  if (Math.abs(value) < ZERO_TOL) return { num: 0, den: 1 };

  const sign = value < 0 ? -1 : 1;
  const absVal = Math.abs(value);

  // Exact integer check
  const nearestInt = Math.round(absVal);
  if (Math.abs(absVal - nearestInt) <= tol * Math.max(1, absVal)) {
    return { num: sign * nearestInt, den: 1 };
  }

  // Continued fraction convergents
  let h1 = 1;
  let h2 = 0;
  let k1 = 0;
  let k2 = 1;
  let b = absVal;

  for (let iter = 0; iter < 24; iter++) {
    const a = Math.floor(b);
    const h = a * h1 + h2;
    const k = a * k1 + k2;
    if (k > maxDen) break;

    const approx = h / k;
    if (Math.abs(absVal - approx) <= tol * Math.max(1, absVal)) {
      return { num: sign * h, den: k };
    }

    h2 = h1;
    h1 = h;
    k2 = k1;
    k1 = k;

    const rem = b - a;
    if (rem < 1e-12) break;
    b = 1 / rem;
  }

  return null;
}

function formatSymbolLatex(sym: string): string {
  // Turn "P1" -> "P_{1}", "w2" -> "w_{2}", keep "P", "w" as-is
  const m = sym.match(/^([A-Za-z])(\d+)$/);
  if (m) return `${m[1]}_{${m[2]}}`;
  return sym;
}

function formatCoeffTerm(
  coeff: number,
  sym: string | null,
  isFirst: boolean
): { text: string; latex: string } {
  const neg = coeff < 0;
  const absVal = Math.abs(coeff);
  const frac = approxFraction(absVal);
  const signText = neg ? (isFirst ? '-' : ' - ') : isFirst ? '' : ' + ';
  const signLatex = neg ? (isFirst ? '-' : ' - ') : isFirst ? '' : ' + ';

  if (!sym) {
    // Pure constant term
    if (frac) {
      if (frac.den === 1) {
        return { text: `${signText}${frac.num}`, latex: `${signLatex}${frac.num}` };
      }
      return {
        text: `${signText}${frac.num}/${frac.den}`,
        latex: `${signLatex}\\frac{${frac.num}}{${frac.den}}`,
      };
    }
    const f = fmtNum(absVal, 3);
    return { text: `${signText}${f}`, latex: `${signLatex}${f}` };
  }

  const symLatex = formatSymbolLatex(sym);
  if (frac) {
    if (frac.den === 1) {
      if (frac.num === 1) {
        return { text: `${signText}${sym}`, latex: `${signLatex}${symLatex}` };
      }
      return {
        text: `${signText}${frac.num}${sym}`,
        latex: `${signLatex}${frac.num}${symLatex}`,
      };
    }
    return {
      text: `${signText}(${frac.num}/${frac.den})${sym}`,
      latex: `${signLatex}\\frac{${frac.num}}{${frac.den}}${symLatex}`,
    };
  }

  const f = fmtNum(absVal, 3);
  return { text: `${signText}${f}${sym}`, latex: `${signLatex}${f}${symLatex}` };
}

/**
 * Format a linear symbolic expression c_0 + sum(c_k * s_k) into both plain text and LaTeX.
 * If divideByEI is true, appends / EI_0 formatting suitable for displacements/rotations.
 */
export function buildSymbolicLinearExpr(
  constant: number,
  coeffs: Record<string, number>,
  symbols: string[],
  previewValues: Record<string, number>,
  options?: { divideByEI?: boolean; tol?: number }
): SymbolicLinearExpr {
  const tol = options?.tol ?? 1e-7;
  const cleanConst = Math.abs(constant) < tol ? 0 : constant;
  const cleanCoeffs: Record<string, number> = {};
  const activeSyms: string[] = [];

  for (const sym of symbols) {
    const val = coeffs[sym] ?? 0;
    if (Math.abs(val) >= tol) {
      cleanCoeffs[sym] = val;
      activeSyms.push(sym);
    }
  }

  const numeric = evaluateSymbolic(cleanConst, cleanCoeffs, previewValues);

  if (activeSyms.length === 0 && cleanConst === 0) {
    return {
      constant: 0,
      coeffs: {},
      text: '0',
      latex: '0',
      numeric: 0,
    };
  }

  const termCount = activeSyms.length + (cleanConst !== 0 ? 1 : 0);

  // Special clean single-term /EI_0 formatting: e.g. \frac{3P}{8EI_0} or -\frac{P}{EI_0}
  if (options?.divideByEI && termCount === 1) {
    const sym = activeSyms[0] ?? null;
    const val = sym ? cleanCoeffs[sym] : cleanConst;
    const neg = val < 0;
    const absVal = Math.abs(val);
    const frac = approxFraction(absVal);
    const signStr = neg ? '-' : '';
    const symLatex = sym ? formatSymbolLatex(sym) : '';
    const symText = sym ?? '';

    if (frac) {
      const numPartLatex =
        sym && frac.num === 1 ? symLatex : `${frac.num}${symLatex}`;
      const numPartText =
        sym && frac.num === 1 ? symText : `${frac.num}${symText}`;
      const denLatex = frac.den === 1 ? 'EI_0' : `${frac.den}EI_0`;
      const denText = frac.den === 1 ? 'EI₀' : `(${frac.den}EI₀)`;
      return {
        constant: cleanConst,
        coeffs: cleanCoeffs,
        text: `${signStr}${numPartText}/${denText}`,
        latex: `${signStr}\\frac{${numPartLatex}}{${denLatex}}`,
        numeric,
      };
    }

    const f = fmtNum(absVal, 3);
    return {
      constant: cleanConst,
      coeffs: cleanCoeffs,
      text: `${signStr}${f}${symText}/EI₀`,
      latex: `${signStr}\\frac{${f}${symLatex}}{EI_0}`,
      numeric,
    };
  }

  // General multi-term (or non-EI) assembly
  const textParts: string[] = [];
  const latexParts: string[] = [];
  let isFirst = true;

  for (const sym of activeSyms) {
    const formatted = formatCoeffTerm(cleanCoeffs[sym], sym, isFirst);
    textParts.push(formatted.text);
    latexParts.push(formatted.latex);
    isFirst = false;
  }

  if (cleanConst !== 0) {
    const formatted = formatCoeffTerm(cleanConst, null, isFirst);
    textParts.push(formatted.text);
    latexParts.push(formatted.latex);
  }

  const rawText = textParts.join('');
  const rawLatex = latexParts.join('');

  if (options?.divideByEI) {
    return {
      constant: cleanConst,
      coeffs: cleanCoeffs,
      text: `(${rawText}) / EI₀`,
      latex: `\\frac{1}{EI_0}\\left(${rawLatex}\\right)`,
      numeric,
    };
  }

  return {
    constant: cleanConst,
    coeffs: cleanCoeffs,
    text: rawText,
    latex: rawLatex,
    numeric,
  };
}

/**
 * Helper to format a load label for geometry diagrams (e.g. "2P", "w", or "20 kN").
 */
export function getLoadDisplayLabel(
  numericVal: number,
  expr: string | undefined,
  unitSuffix: string,
  useAbs = false
): string {
  if (expr && expr.trim()) {
    const parsed = parseSymbolicLoad(expr);
    if (parsed.valid && parsed.isSymbolic) {
      const cleaned = expr.trim();
      if (useAbs && cleaned.startsWith('-')) {
        return cleaned.slice(1).trim();
      }
      return cleaned;
    }
  }
  const v = useAbs ? Math.abs(numericVal) : numericVal;
  return `${fmtNum(v, 2)} ${unitSuffix}`;
}

export interface SymbolicModelContext {
  hasSymbols: boolean;
  symbols: string[];
  hasConstantPart: boolean;
  previewValues: Record<string, number>;
  /** Numeric model evaluated at previewValues */
  resolvedModel: FrameModel;
}

/**
 * Scan all nodalLoads and memberLoads in a FrameModel to detect symbolic variables,
 * build previewValues, and return a resolved numeric FrameModel for standard solvers.
 */
export function extractSymbolicContext(model: FrameModel): SymbolicModelContext {
  const symbolSet = new Set<string>();
  let hasConstantPart = false;

  const inspect = (expr: string | undefined, fallbackNum: number) => {
    const parsed =
      expr !== undefined && expr.trim() !== ''
        ? parseSymbolicLoad(expr)
        : parseSymbolicLoad(fallbackNum);
    if (parsed.valid) {
      for (const s of Object.keys(parsed.coeffs)) {
        symbolSet.add(s);
      }
      if (Math.abs(parsed.constant) > ZERO_TOL) {
        hasConstantPart = true;
      }
    }
  };

  for (const nl of model.nodalLoads) {
    inspect(nl.fxExpr, nl.fx);
    inspect(nl.fyExpr, nl.fy);
    inspect(nl.mzExpr, nl.mz);
  }
  for (const ml of model.memberLoads) {
    inspect(ml.wExpr, ml.w);
    if (ml.type === 'linear') {
      inspect(ml.w2Expr, ml.w2 ?? 0);
    }
  }

  // Order symbols: P-family first, then w/W/q, then M, then alphabetical
  const symPriority = (s: string): number => {
    if (s === 'P') return 0;
    if (s.startsWith('P')) return 1;
    if (s === 'w') return 2;
    if (s === 'W' || s.startsWith('w') || s === 'q') return 3;
    if (s === 'M' || s.startsWith('M')) return 4;
    return 10;
  };
  const symbols = Array.from(symbolSet).sort((a, b) => {
    const pa = symPriority(a);
    const pb = symPriority(b);
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });

  if (symbols.length === 0) {
    return {
      hasSymbols: false,
      symbols: [],
      hasConstantPart,
      previewValues: {},
      resolvedModel: model,
    };
  }

  const previewValues: Record<string, number> = {};
  for (const s of symbols) {
    const raw = model.symbolicValues?.[s];
    previewValues[s] = raw !== undefined && Number.isFinite(raw) ? raw : 1;
  }

  const evalField = (expr: string | undefined, fallbackNum: number): number => {
    if (expr !== undefined && expr.trim() !== '') {
      const p = parseSymbolicLoad(expr, previewValues);
      if (p.valid) return p.numericValue;
    }
    return fallbackNum;
  };

  const resolvedNodalLoads: NodalLoad[] = model.nodalLoads.map((nl) => ({
    ...nl,
    fx: evalField(nl.fxExpr, nl.fx),
    fy: evalField(nl.fyExpr, nl.fy),
    mz: evalField(nl.mzExpr, nl.mz),
  }));

  const resolvedMemberLoads: MemberLoad[] = model.memberLoads.map((ml) => ({
    ...ml,
    w: evalField(ml.wExpr, ml.w),
    w2: ml.type === 'linear' ? evalField(ml.w2Expr, ml.w2 ?? 0) : ml.w2,
  }));

  return {
    hasSymbols: true,
    symbols,
    hasConstantPart,
    previewValues,
    resolvedModel: {
      ...model,
      symbolicValues: previewValues,
      nodalLoads: resolvedNodalLoads,
      memberLoads: resolvedMemberLoads,
    },
  };
}

/**
 * Build a numeric FrameModel containing ONLY the loads proportional to a single
 * target symbol (at targetSymbol = 1, all other symbols = 0, constant = 0),
 * or ONLY the constant numeric loads if targetSymbol === null.
 */
function buildBasisModel(model: FrameModel, targetSymbol: string | null): FrameModel {
  const extractComponent = (expr: string | undefined, fallbackNum: number): number => {
    const parsed =
      expr !== undefined && expr.trim() !== ''
        ? parseSymbolicLoad(expr)
        : parseSymbolicLoad(fallbackNum);
    if (!parsed.valid) return 0;
    if (targetSymbol === null) return parsed.constant;
    return parsed.coeffs[targetSymbol] ?? 0;
  };

  const nodalLoads: NodalLoad[] = [];
  for (const nl of model.nodalLoads) {
    const fx = extractComponent(nl.fxExpr, nl.fx);
    const fy = extractComponent(nl.fyExpr, nl.fy);
    const mz = extractComponent(nl.mzExpr, nl.mz);
    if (Math.abs(fx) > ZERO_TOL || Math.abs(fy) > ZERO_TOL || Math.abs(mz) > ZERO_TOL) {
      nodalLoads.push({
        id: nl.id,
        nodeId: nl.nodeId,
        fx,
        fy,
        mz,
      });
    }
  }

  const memberLoads: MemberLoad[] = [];
  for (const ml of model.memberLoads) {
    const w = extractComponent(ml.wExpr, ml.w);
    const w2 = ml.type === 'linear' ? extractComponent(ml.w2Expr, ml.w2 ?? 0) : undefined;
    const active =
      Math.abs(w) > ZERO_TOL || (w2 !== undefined && Math.abs(w2) > ZERO_TOL);
    if (active) {
      memberLoads.push({
        id: ml.id,
        memberId: ml.memberId,
        type: ml.type,
        direction: ml.direction,
        w,
        a: ml.a,
        b: ml.b,
        w2,
      });
    }
  }

  return {
    ...model,
    nodalLoads,
    memberLoads,
  };
}

/**
 * Solve exact linear symbolic superposition across all detected load symbols
 * using unit-load basis FEM runs (symbol = 1, others = 0).
 */
export function solveSymbolicAnalysis(
  ctx: SymbolicModelContext,
  mainFemNodes: NodeResult[],
  mainFemMembers: MemberResult[]
): SymbolicAnalysisResult | undefined {
  if (!ctx.hasSymbols || ctx.symbols.length === 0) return undefined;

  const { symbols, hasConstantPart, previewValues, resolvedModel } = ctx;
  const baseEI = resolvedModel.baseEI;

  // Solve unit basis for each symbol
  const basisMap = new Map<string, { nodes: NodeResult[]; members: MemberResult[] }>();
  const basisCases: SymbolicBasisSummary[] = [];

  for (const sym of symbols) {
    const unitModel = buildBasisModel(resolvedModel, sym);
    const fem = solveFrameDSM(unitModel);
    basisMap.set(sym, { nodes: fem.nodes, members: fem.members });
    basisCases.push({
      symbol: sym,
      previewValue: previewValues[sym] ?? 1,
      nodes: fem.nodes,
      members: fem.members,
    });
  }

  // Solve constant-only part if present
  let constResult: { nodes: NodeResult[]; members: MemberResult[] } | null = null;
  if (hasConstantPart) {
    const constModel = buildBasisModel(resolvedModel, null);
    const fem = solveFrameDSM(constModel);
    constResult = { nodes: fem.nodes, members: fem.members };
  }

  let maxSuperpositionError = 0;

  const combineNodeField = (
    nodeIdx: number,
    getter: (n: NodeResult) => number,
    scale = 1,
    divideByEI = false
  ): SymbolicLinearExpr => {
    const c0 = constResult ? getter(constResult.nodes[nodeIdx]) * scale : 0;
    const coeffs: Record<string, number> = {};
    for (const sym of symbols) {
      const b = basisMap.get(sym)!;
      coeffs[sym] = getter(b.nodes[nodeIdx]) * scale;
    }
    const expr = buildSymbolicLinearExpr(c0, coeffs, symbols, previewValues, {
      divideByEI,
    });
    const refVal = getter(mainFemNodes[nodeIdx]) * scale;
    maxSuperpositionError = Math.max(maxSuperpositionError, Math.abs(expr.numeric - refVal));
    return expr;
  };

  const combineMemberField = (
    memIdx: number,
    getter: (m: MemberResult) => number
  ): SymbolicLinearExpr => {
    const c0 = constResult ? getter(constResult.members[memIdx]) : 0;
    const coeffs: Record<string, number> = {};
    for (const sym of symbols) {
      const b = basisMap.get(sym)!;
      coeffs[sym] = getter(b.members[memIdx]);
    }
    const expr = buildSymbolicLinearExpr(c0, coeffs, symbols, previewValues);
    const refVal = getter(mainFemMembers[memIdx]);
    maxSuperpositionError = Math.max(maxSuperpositionError, Math.abs(expr.numeric - refVal));
    return expr;
  };

  const symbolicNodes: SymbolicNodeResult[] = mainFemNodes.map((n, idx) => ({
    nodeId: n.nodeId,
    support: n.support,
    rx: combineNodeField(idx, (x) => x.rx),
    ry: combineNodeField(idx, (x) => x.ry),
    mz: combineNodeField(idx, (x) => x.mz),
    uxEI: combineNodeField(idx, (x) => x.ux, baseEI, true),
    uyEI: combineNodeField(idx, (x) => x.uy, baseEI, true),
    thetaEI: combineNodeField(idx, (x) => -x.theta, baseEI, true),
  }));

  const symbolicMembers: SymbolicMemberResult[] = mainFemMembers.map((m, idx) => ({
    memberId: m.memberId,
    startNodeId: m.startNodeId,
    endNodeId: m.endNodeId,
    isAxial: m.isAxial,
    isRigid: m.isRigid,
    mStart: combineMemberField(idx, (x) => evalPiecewise(x.momentPoly, 0)),
    mEnd: combineMemberField(idx, (x) => evalPiecewise(x.momentPoly, x.length)),
    vStart: combineMemberField(idx, (x) => evalPiecewise(x.shearPoly, 0)),
    vEnd: combineMemberField(idx, (x) => evalPiecewise(x.shearPoly, x.length)),
    nStart: combineMemberField(idx, (x) => evalPiecewise(x.axialPoly, 0)),
    nEnd: combineMemberField(idx, (x) => evalPiecewise(x.axialPoly, x.length)),
  }));

  // Build symbolic displacement query expression
  const dq = resolvedModel.displacementQuery;
  const dqNode = symbolicNodes.find((n) => n.nodeId === dq.nodeId);
  const queryDispEI = dqNode
    ? {
        nodeId: dq.nodeId,
        dof: dq.dof,
        expr:
          dq.dof === 'ux'
            ? dqNode.uxEI
            : dq.dof === 'uy'
              ? dqNode.uyEI
              : dqNode.thetaEI,
      }
    : undefined;

  return {
    active: true,
    symbols,
    hasConstantPart,
    previewValues,
    nodes: symbolicNodes,
    members: symbolicMembers,
    queryDispEI,
    basisCases,
    maxSuperpositionError,
  };
}
