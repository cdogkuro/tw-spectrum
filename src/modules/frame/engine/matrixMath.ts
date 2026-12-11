import type { PolySegment } from '../types/frame';

export const EPS = 1e-9;

export function cleanZero(v: number, tol = 1e-8): number {
  return Math.abs(v) < tol ? 0 : v;
}

export function fmtNum(v: number, digits = 3): string {
  const c = cleanZero(v, Math.pow(10, -(digits + 3)));
  if (c === 0) return '0';
  const s = c.toFixed(digits);
  if (digits <= 0) return s === '-0' ? '0' : s;
  const trimmed = s.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

export function fmtSigned(v: number, digits = 3): string {
  const c = cleanZero(v, Math.pow(10, -(digits + 3)));
  if (c >= 0) return `+${fmtNum(c, digits)}`;
  return fmtNum(c, digits);
}

/** Create zero matrix of rows x cols */
export function zeros(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
}

export function matTranspose(A: number[][]): number[][] {
  const rows = A.length;
  const cols = A[0]?.length ?? 0;
  const T = zeros(cols, rows);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      T[j][i] = A[i][j];
    }
  }
  return T;
}

export function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const n = A[0]?.length ?? 0;
  const p = B[0]?.length ?? 0;
  const C = zeros(m, p);
  for (let i = 0; i < m; i++) {
    for (let k = 0; k < n; k++) {
      const aik = A[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < p; j++) {
        C[i][j] += aik * B[k][j];
      }
    }
  }
  return C;
}

export function matVecMul(A: number[][], x: number[]): number[] {
  const m = A.length;
  const n = x.length;
  const y = new Array<number>(m).fill(0);
  for (let i = 0; i < m; i++) {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      sum += A[i][j] * x[j];
    }
    y[i] = sum;
  }
  return y;
}

/**
 * Solve linear system A x = b using Gaussian elimination with scaled partial pivoting.
 * Returns null if the matrix is singular / unstable.
 */
export function solveLinearSystem(A: number[][], b: number[], tol = 1e-11): number[] | null {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);

  // Estimate matrix norm for relative singularity threshold
  let maxEntry = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = Math.abs(M[i][j]);
      if (a > maxEntry) maxEntry = a;
    }
  }
  if (maxEntry < tol) return null;

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotMax = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > pivotMax) {
        pivotMax = val;
        pivotRow = row;
      }
    }
    if (pivotMax <= maxEntry * tol) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      if (factor === 0) continue;
      M[row][col] = 0;
      for (let k = col + 1; k <= n; k++) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    if (Math.abs(M[i][i]) <= maxEntry * tol) return null;
    x[i] = sum / M[i][i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

/**
 * Solve linear system A x = b using row-equilibrated Gaussian elimination with partial pivoting.
 * Safely handles mixed-scale KKT / saddle-point systems (e.g., EA >> EI and rigid-member constraints).
 */
export function solveLinearSystemEquilibrated(
  A: number[][],
  b: number[],
  tol = 1e-12
): number[] | null {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);

  // Row equilibration: normalize each row by its infinity norm over A
  for (let i = 0; i < n; i++) {
    let rowMax = 0;
    for (let j = 0; j < n; j++) {
      const a = Math.abs(M[i][j]);
      if (a > rowMax) rowMax = a;
    }
    if (rowMax === 0 || !Number.isFinite(rowMax)) return null;
    for (let j = 0; j <= n; j++) {
      M[i][j] /= rowMax;
    }
  }

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotMax = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > pivotMax) {
        pivotMax = val;
        pivotRow = row;
      }
    }
    if (pivotMax <= tol) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      if (factor === 0) continue;
      M[row][col] = 0;
      for (let k = col + 1; k <= n; k++) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    if (Math.abs(M[i][i]) <= tol) return null;
    x[i] = sum / M[i][i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

/**
 * Compute a basis for the nullspace of matrix C (m x n) via RREF, along with free & pivot column indices.
 */
export function computeNullspaceWithFreeCols(
  C: number[][],
  numCols: number,
  tol = 1e-9
): {
  basis: number[][];
  freeCols: number[];
  pivotCols: number[];
} {
  if (numCols === 0) return { basis: [], freeCols: [], pivotCols: [] };
  const m = C.length;
  const M = C.map((row) => [...row]);

  const pivotCols: number[] = [];
  let pivotRow = 0;

  for (let col = 0; col < numCols && pivotRow < m; col++) {
    let bestRow = pivotRow;
    let bestVal = Math.abs(M[pivotRow][col]);
    for (let r = pivotRow + 1; r < m; r++) {
      const val = Math.abs(M[r][col]);
      if (val > bestVal) {
        bestVal = val;
        bestRow = r;
      }
    }
    if (bestVal <= tol) continue;

    if (bestRow !== pivotRow) {
      const tmp = M[pivotRow];
      M[pivotRow] = M[bestRow];
      M[bestRow] = tmp;
    }

    const piv = M[pivotRow][col];
    for (let j = col; j < numCols; j++) {
      M[pivotRow][j] /= piv;
    }

    for (let r = 0; r < m; r++) {
      if (r === pivotRow) continue;
      const factor = M[r][col];
      if (Math.abs(factor) <= tol) continue;
      for (let j = col; j < numCols; j++) {
        M[r][j] -= factor * M[pivotRow][j];
      }
    }

    pivotCols.push(col);
    pivotRow++;
  }

  const pivotSet = new Set(pivotCols);
  const freeCols: number[] = [];
  for (let j = 0; j < numCols; j++) {
    if (!pivotSet.has(j)) freeCols.push(j);
  }

  const basis: number[][] = [];
  for (const fc of freeCols) {
    const vec = new Array<number>(numCols).fill(0);
    vec[fc] = 1;
    for (let i = 0; i < pivotCols.length; i++) {
      const pc = pivotCols[i];
      vec[pc] = cleanZero(-M[i][fc], tol);
    }
    basis.push(vec);
  }
  return { basis, freeCols, pivotCols };
}

/**
 * Compute a basis for the nullspace of matrix C (m x n) via RREF.
 * Used to find exact independent inextensible sway modes of a 2D plane frame.
 */
export function computeNullspaceBasis(C: number[][], numCols: number, tol = 1e-9): number[][] {
  return computeNullspaceWithFreeCols(C, numCols, tol).basis;
}

// ============================================================
// Polynomial & Piecewise Polynomial Exact Analytical Integration
// ============================================================

export function evalPoly(coeffs: number[], x: number): number {
  let sum = 0;
  let xp = 1;
  for (let i = 0; i < coeffs.length; i++) {
    sum += coeffs[i] * xp;
    xp *= x;
  }
  return sum;
}

export function addPoly(a: number[], b: number[]): number[] {
  const len = Math.max(a.length, b.length);
  const out = new Array<number>(len).fill(0);
  for (let i = 0; i < len; i++) {
    out[i] = (a[i] ?? 0) + (b[i] ?? 0);
  }
  return trimPoly(out);
}

export function scalePoly(a: number[], s: number): number[] {
  return trimPoly(a.map((c) => c * s));
}

export function mulPoly(a: number[], b: number[]): number[] {
  if (a.length === 0 || b.length === 0) return [0];
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      out[i + j] += a[i] * b[j];
    }
  }
  return trimPoly(out);
}

export function trimPoly(a: number[], tol = 1e-9): number[] {
  const out = a.map((c) => cleanZero(c, tol));
  while (out.length > 1 && out[out.length - 1] === 0) {
    out.pop();
  }
  return out.length === 0 ? [0] : out;
}

/** Exact definite integral of polynomial P(x) from x0 to x1 */
export function integratePoly(coeffs: number[], x0: number, x1: number): number {
  let sum = 0;
  for (let k = 0; k < coeffs.length; k++) {
    const c = coeffs[k];
    if (c === 0) continue;
    sum += (c / (k + 1)) * (Math.pow(x1, k + 1) - Math.pow(x0, k + 1));
  }
  return sum;
}

/** Evaluate piecewise polynomial at x (using right-limit at interior breakpoints unless x === L) */
export function evalPiecewise(segs: PolySegment[], x: number): number {
  if (segs.length === 0) return 0;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const isLast = i === segs.length - 1;
    if (x >= seg.x0 - 1e-9 && (isLast ? x <= seg.x1 + 1e-9 : x < seg.x1 - 1e-9)) {
      return evalPoly(seg.coeffs, x);
    }
  }
  const last = segs[segs.length - 1];
  return evalPoly(last.coeffs, x);
}

/** Exact analytical integral of P(x) * Q(x) over [0, L] handling arbitrary breakpoints */
export function integratePiecewiseProduct(
  segsA: PolySegment[],
  segsB: PolySegment[]
): {
  total: number;
  segments: Array<{ x0: number; x1: number; coeffsA: number[]; coeffsB: number[]; value: number }>;
} {
  const pts = new Set<number>();
  for (const s of segsA) {
    pts.add(Number(s.x0.toFixed(8)));
    pts.add(Number(s.x1.toFixed(8)));
  }
  for (const s of segsB) {
    pts.add(Number(s.x0.toFixed(8)));
    pts.add(Number(s.x1.toFixed(8)));
  }
  const sorted = Array.from(pts).sort((a, b) => a - b);
  const segments: Array<{
    x0: number;
    x1: number;
    coeffsA: number[];
    coeffsB: number[];
    value: number;
  }> = [];
  let total = 0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const x0 = sorted[i];
    const x1 = sorted[i + 1];
    if (x1 - x0 <= 1e-8) continue;
    const xm = 0.5 * (x0 + x1);
    const segA = segsA.find((s) => xm >= s.x0 - 1e-7 && xm <= s.x1 + 1e-7) ?? segsA[0];
    const segB = segsB.find((s) => xm >= s.x0 - 1e-7 && xm <= s.x1 + 1e-7) ?? segsB[0];
    const cA = segA ? segA.coeffs : [0];
    const cB = segB ? segB.coeffs : [0];
    const prod = mulPoly(cA, cB);
    const val = integratePoly(prod, x0, x1);
    total += val;
    segments.push({ x0, x1, coeffsA: cA, coeffsB: cB, value: val });
  }

  return { total: cleanZero(total, 1e-9), segments };
}

/** Combine piecewise polynomials: sum_k weight[k] * segList[k] */
export function combinePiecewise(
  items: Array<{ weight: number; segs: PolySegment[] }>
): PolySegment[] {
  const pts = new Set<number>();
  for (const it of items) {
    for (const s of it.segs) {
      pts.add(Number(s.x0.toFixed(8)));
      pts.add(Number(s.x1.toFixed(8)));
    }
  }
  const sorted = Array.from(pts).sort((a, b) => a - b);
  const result: PolySegment[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const x0 = sorted[i];
    const x1 = sorted[i + 1];
    if (x1 - x0 <= 1e-8) continue;
    const xm = 0.5 * (x0 + x1);
    let acc = [0];
    for (const it of items) {
      if (Math.abs(it.weight) < 1e-12) continue;
      const seg = it.segs.find((s) => xm >= s.x0 - 1e-7 && xm <= s.x1 + 1e-7);
      if (seg) {
        acc = addPoly(acc, scalePoly(seg.coeffs, it.weight));
      }
    }
    result.push({ x0, x1, coeffs: trimPoly(acc) });
  }
  return result;
}

/** Format a polynomial c[0] + c[1]x + c[2]x^2 + ... into clean LaTeX */
export function formatPolyLatex(coeffs: number[], variable = 'x', digits = 2): string {
  const cleaned = trimPoly(coeffs, 1e-5);
  const terms: string[] = [];
  for (let k = 0; k < cleaned.length; k++) {
    const c = cleanZero(cleaned[k], 1e-5);
    if (c === 0) continue;
    const absVal = Math.abs(c);
    const numStr = fmtNum(absVal, digits);
    let body = '';
    if (k === 0) {
      body = numStr;
    } else if (k === 1) {
      body = Math.abs(absVal - 1) < 1e-5 ? variable : `${numStr}${variable}`;
    } else {
      body = Math.abs(absVal - 1) < 1e-5 ? `${variable}^{${k}}` : `${numStr}${variable}^{${k}}`;
    }
    if (terms.length === 0) {
      terms.push(c < 0 ? `-${body}` : body);
    } else {
      terms.push(c < 0 ? `- ${body}` : `+ ${body}`);
    }
  }
  return terms.length === 0 ? '0' : terms.join(' ');
}

/** Format piecewise polynomial into concise LaTeX */
export function formatPiecewiseLatex(segs: PolySegment[], digits = 2): string {
  if (segs.length === 0) return '0';
  if (segs.length === 1) {
    return formatPolyLatex(segs[0].coeffs, 'x', digits);
  }
  const rows = segs.map(
    (s) =>
      `${formatPolyLatex(s.coeffs, 'x', digits)}, & \\; ${fmtNum(s.x0, 2)} \\le x \\le ${fmtNum(s.x1, 2)}`
  );
  return `\\begin{cases} ${rows.join(' \\\\ ')} \\end{cases}`;
}

/** Format a numeric matrix into LaTeX bmatrix */
export function formatMatrixLatex(M: number[][], digits = 2): string {
  const rows = M.map((row) => row.map((v) => fmtNum(v, digits)).join(' & '));
  return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix}`;
}

/** Format a numeric column vector into LaTeX bmatrix */
export function formatVectorLatex(v: number[], digits = 3): string {
  return `\\begin{bmatrix} ${v.map((x) => fmtNum(x, digits)).join(' \\\\ ')} \\end{bmatrix}`;
}
