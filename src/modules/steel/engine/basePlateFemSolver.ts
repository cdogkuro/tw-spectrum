import type {
  BasePlateColumnOrientation,
  BasePlateFemContourGrid,
  BasePlateFemPeakPoint,
  CustomAnchorCoord,
  SteelSectionCategory,
} from '../types/steel';

export type BasePlateFemMeshType = 'smoothed_anchor' | 'structured';
export type BasePlateFemSupportMode = 'rigid_contact' | 'winkler';

export interface BasePlateFemInput {
  N: number; // Plate length along X (mm)
  B: number; // Plate width along Y (mm)
  tpMm: number; // Plate thickness (mm)
  colCategory: SteelSectionCategory;
  colOrientation: BasePlateColumnOrientation;
  dAlongN: number; // Column depth along X (mm)
  bAlongB: number; // Column width along Y (mm)
  /** Concrete bearing stress plane s(x,y) = c0 + cx*x + cy*y (MPa, >0 = compression) */
  bearingC0: number;
  bearingCx: number;
  bearingCy: number;
  /** Anchor coordinates (mm) and individual tension forces (kN, >= 0) */
  anchors: CustomAnchorCoord[];
  anchorTensionsKN: number[];
  /** Nominal anchor bolt diameter da (mm), used for nut/washer patch & anchor mesh cushion */
  anchorDiaMm?: number;
  /** Target element count per axis (16, 24, or 30; default 30) */
  targetMeshSize?: 16 | 24 | 30;
  /** Mesh type: 'smoothed_anchor' (anchor-conforming Laplacian Q4) or 'structured' */
  meshType?: BasePlateFemMeshType;
  /** Concrete foundation support model: 'rigid_contact' or 'winkler' */
  supportMode?: BasePlateFemSupportMode;
  /** Subgrade modulus ks (N/mm³) for Winkler compression-only springs */
  winklerKsNPerMm3?: number;
  /** Total column factored axial compression (N, >0 = compression) for Winkler equilibrium */
  puN?: number;
  /** Total column factored X-moment (N·mm, >0 compresses +X) for Winkler equilibrium */
  muxNmm?: number;
  /** Total column factored Y-moment (N·mm, >0 compresses +Y) for Winkler equilibrium */
  muyNmm?: number;
  /** Anchor tensile stress area At (mm²) for Winkler anchor spring stiffness */
  anchorAtMm2?: number;
  /** Anchor embedment depth hef (mm) for Winkler anchor spring stiffness */
  anchorEmbedmentMm?: number;
  /** Grout pad thickness tg (mm) */
  groutThicknessMm?: number;
}

export interface BasePlateFemResult {
  /** Max absolute bending moment about Y-axis (bending along X), kN·m/m (= N·mm/mm) */
  mxxMaxKNmPerM: number;
  /** Max absolute bending moment about X-axis (bending along Y), kN·m/m */
  myyMaxKNmPerM: number;
  /** Max twisting moment |Mxy|, kN·m/m */
  mxyMaxKNmPerM: number;
  /** Max principal bending moment, kN·m/m */
  mPrincipalMaxKNmPerM: number;
  /** Governing plate bending moment for thickness check = max(|Mxx|, |Myy|), kN·m/m */
  mDesignKNmPerM: number;
  /** Peak plate bending moment in compression zone (upward bearing), kN·m/m */
  mCompMaxKNmPerM: number;
  /** Peak plate bending moment in tension zone (anchor pull), kN·m/m */
  mTensMaxKNmPerM: number;
  /** Max absolute transverse plate shear Vxx (kN/m) */
  vxxMaxKNPerM: number;
  /** Max absolute transverse plate shear Vyy (kN/m) */
  vyyMaxKNPerM: number;
  /** Max plate relative bending deflection |w_rel| (mm) */
  maxDeflectionMm: number;
  /** Mesh dimensions (elements along X × Y) */
  meshNx: number;
  meshNy: number;
  meshType: BasePlateFemMeshType;
  supportMode: BasePlateFemSupportMode;
  winklerKsNPerMm3: number;
  winklerIterations: number;
  winklerQMaxMpa: number;
  /** Full 2D element-grid contour fields for interactive visualization */
  contour: BasePlateFemContourGrid;
}

/** Build sorted non-uniform 1D grid coordinates aligned to column structural lines */
function buildAxisGrid(halfSpan: number, keyPoints: number[], targetElements = 30): number[] {
  const uniqueKeys: number[] = [-halfSpan, halfSpan];
  for (const kp of keyPoints) {
    if (kp > -halfSpan + 8 && kp < halfSpan - 8) {
      uniqueKeys.push(kp);
    }
  }
  uniqueKeys.sort((a, b) => a - b);

  const dedup: number[] = [uniqueKeys[0]];
  for (let i = 1; i < uniqueKeys.length; i++) {
    if (uniqueKeys[i] - dedup[dedup.length - 1] > 8) {
      dedup.push(uniqueKeys[i]);
    }
  }
  if (halfSpan - dedup[dedup.length - 1] > 1) {
    dedup[dedup.length - 1] = halfSpan;
  }

  const segCount = Math.max(dedup.length - 1, 1);
  const segLens: number[] = [];
  for (let i = 0; i < segCount; i++) {
    segLens.push(dedup[i + 1] - dedup[i]);
  }
  const totalSpan = 2 * halfSpan;
  const target = Math.max(targetElements, segCount * 2);
  const minPerSeg = Math.max(2, Math.floor(target / (segCount * 4)));

  const counts = segLens.map((len) =>
    Math.max(minPerSeg, Math.round((len / totalSpan) * target))
  );

  let sum = counts.reduce((acc, c) => acc + c, 0);
  while (sum < target) {
    let bestIdx = 0;
    let bestRatio = -1;
    for (let i = 0; i < segCount; i++) {
      const ratio = segLens[i] / counts[i];
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestIdx = i;
      }
    }
    counts[bestIdx]++;
    sum++;
  }
  while (sum > target) {
    let bestIdx = -1;
    let smallestRatio = Infinity;
    for (let i = 0; i < segCount; i++) {
      if (counts[i] <= 2) continue;
      const ratio = segLens[i] / counts[i];
      if (ratio < smallestRatio) {
        smallestRatio = ratio;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    counts[bestIdx]--;
    sum--;
  }

  const coords: number[] = [dedup[0]];
  for (let i = 0; i < segCount; i++) {
    const a = dedup[i];
    const segLen = segLens[i];
    const nSub = counts[i];
    for (let k = 1; k <= nSub; k++) {
      coords.push(a + (segLen * k) / nSub);
    }
  }
  return coords;
}

/** Binary search for element index containing coordinate v in sorted grid coords */
function findGridCell(coords: number[], v: number): number {
  let lo = 0;
  let hi = coords.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (v >= coords[mid + 1]) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** In-place banded symmetric Cholesky factorization: K = U^T U (upper-band storage) */
function factorizeBandCholesky(Kband: Float64Array, nDof: number, bw: number): void {
  for (let i = 0; i < nDof; i++) {
    const iBase = i * bw;
    let diag = Kband[iBase];
    if (diag <= 1e-12) diag = 1e-12;
    const root = Math.sqrt(diag);
    Kband[iBase] = root;
    const invRoot = 1 / root;
    const maxOff = Math.min(bw, nDof - i);
    let lastNz = 0;
    for (let off = 1; off < maxOff; off++) {
      const v = Kband[iBase + off];
      if (v !== 0) {
        Kband[iBase + off] = v * invRoot;
        lastNz = off;
      }
    }
    for (let off = 1; off <= lastNz; off++) {
      const uik = Kband[iBase + off];
      if (uik === 0) continue;
      const rowK = i + off;
      const rowKBase = rowK * bw;
      const limit = Math.min(lastNz - off + 1, nDof - rowK);
      const srcBase = iBase + off;
      for (let m = 0; m < limit; m++) {
        Kband[rowKBase + m] -= uik * Kband[srcBase + m];
      }
    }
  }
}

/** Solve U^T U u = rhs using factored upper-band Cholesky matrix */
function solveBandCholesky(
  Kband: Float64Array,
  rhs: Float64Array,
  nDof: number,
  bw: number
): Float64Array {
  const U = new Float64Array(rhs);
  for (let i = 0; i < nDof; i++) {
    const iBase = i * bw;
    const yi = U[i] / Kband[iBase];
    U[i] = yi;
    if (yi === 0) continue;
    const maxOff = Math.min(bw, nDof - i);
    for (let off = 1; off < maxOff; off++) {
      const uik = Kband[iBase + off];
      if (uik !== 0) U[i + off] -= uik * yi;
    }
  }
  for (let i = nDof - 1; i >= 0; i--) {
    const iBase = i * bw;
    let sum = U[i];
    const maxOff = Math.min(bw, nDof - i);
    for (let off = 1; off < maxOff; off++) {
      const uik = Kband[iBase + off];
      if (uik !== 0) sum -= uik * U[i + off];
    }
    U[i] = sum / Kband[iBase];
  }
  return U;
}

/** Solve 3x3 linear system A * x = b via Gaussian elimination with partial pivoting */
function solve3x3(A: number[][], b: number[]): number[] | null {
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    let best = Math.abs(M[col][col]);
    for (let r = col + 1; r < 3; r++) {
      const v = Math.abs(M[r][col]);
      if (v > best) {
        best = v;
        pivot = r;
      }
    }
    if (best < 1e-18 || !Number.isFinite(best)) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    for (let r = col + 1; r < 3; r++) {
      const factor = M[r][col] / diag;
      for (let c = col; c < 4; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = M[r][3];
    for (let c = r + 1; c < 3; c++) s -= M[r][c] * x[c];
    x[r] = s / M[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}

/** Compute signed peak (max |v|), min, and max for an element field using true element centroids */
function computeFieldPeak(
  arr: Float32Array,
  clampedElem: Uint8Array,
  elemCx: Float64Array,
  elemCy: Float64Array,
  nElem: number,
  skipClamped: boolean
): BasePlateFemPeakPoint {
  let minVal = Infinity;
  let maxVal = -Infinity;
  let bestAbs = -1;
  let bestVal = 0;
  let bestX = 0;
  let bestY = 0;

  for (let idx = 0; idx < nElem; idx++) {
    if (skipClamped && clampedElem[idx]) continue;
    const v = arr[idx];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
    const av = Math.abs(v);
    if (av > bestAbs) {
      bestAbs = av;
      bestVal = v;
      bestX = elemCx[idx];
      bestY = elemCy[idx];
    }
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  return {
    val: bestVal,
    xMm: bestX,
    yMm: bestY,
    minVal,
    maxVal,
  };
}

/** Check minimum corner Jacobian determinant for a single CCW Q4 element */
function quadMinCornerDetJ(
  x0: number, y0: number,
  x1: number, y1: number,
  x2: number, y2: number,
  x3: number, y3: number
): number {
  // 2× triangle area at each of the 4 corners equals 4 * detJ at that corner
  const a0 = (x1 - x0) * (y3 - y0) - (y1 - y0) * (x3 - x0);
  const a1 = (x2 - x1) * (y0 - y1) - (y2 - y1) * (x0 - x1);
  const a2 = (x3 - x2) * (y1 - y2) - (y3 - y2) * (x1 - x2);
  const a3 = (x0 - x3) * (y2 - y3) - (y0 - y3) * (x2 - x3);
  return 0.25 * Math.min(a0, a1, a2, a3);
}

/**
 * Anchor-Conforming Laplacian-Smoothed Q4 Mesher:
 * Snaps nearest free interior mesh nodes directly onto every anchor bolt center,
 * forms a gentle midas-style circular transition ring around each anchor, and applies
 * Jacobian-guarded 8-neighbor Laplacian smoothing while holding plate borders and
 * column footprint nodes fixed.
 */
function buildAnchorConformingMesh(
  nodeX: Float64Array,
  nodeY: Float64Array,
  nx: number,
  ny: number,
  isNodeClamped: Uint8Array,
  anchors: CustomAnchorCoord[],
  anchorDiaMm: number,
  N: number,
  B: number
): { anchorNodeMap: Int32Array } {
  const nNodesX = nx + 1;
  const nNodesY = ny + 1;
  const nNodes = nNodesX * nNodesY;
  const nodeIndex = (ix: number, iy: number) => ix * nNodesY + iy;

  const isPinned = new Uint8Array(nNodes);
  for (let ix = 0; ix < nNodesX; ix++) {
    for (let iy = 0; iy < nNodesY; iy++) {
      const ni = nodeIndex(ix, iy);
      if (ix === 0 || ix === nx || iy === 0 || iy === ny || isNodeClamped[ni]) {
        isPinned[ni] = 1;
      }
    }
  }

  const avgHx = N / nx;
  const avgHy = B / ny;
  const minDetJThreshold = 0.06 * 0.25 * avgHx * avgHy;

  const isMoveSafe = (ix: number, iy: number, candX: number, candY: number): boolean => {
    const ni = nodeIndex(ix, iy);
    const oldX = nodeX[ni];
    const oldY = nodeY[ni];
    nodeX[ni] = candX;
    nodeY[ni] = candY;
    let ok = true;
    const ex0 = Math.max(0, ix - 1);
    const ex1 = Math.min(nx - 1, ix);
    const ey0 = Math.max(0, iy - 1);
    const ey1 = Math.min(ny - 1, iy);
    for (let ex = ex0; ex <= ex1 && ok; ex++) {
      for (let ey = ey0; ey <= ey1; ey++) {
        const n0 = nodeIndex(ex, ey);
        const n1 = nodeIndex(ex + 1, ey);
        const n2 = nodeIndex(ex + 1, ey + 1);
        const n3 = nodeIndex(ex, ey + 1);
        if (
          quadMinCornerDetJ(
            nodeX[n0], nodeY[n0],
            nodeX[n1], nodeY[n1],
            nodeX[n2], nodeY[n2],
            nodeX[n3], nodeY[n3]
          ) < minDetJThreshold
        ) {
          ok = false;
          break;
        }
      }
    }
    nodeX[ni] = oldX;
    nodeY[ni] = oldY;
    return ok;
  };

  const smoothInteriorPass = (omega: number, iterations: number) => {
    for (let it = 0; it < iterations; it++) {
      for (let ix = 1; ix < nx; ix++) {
        for (let iy = 1; iy < ny; iy++) {
          const ni = nodeIndex(ix, iy);
          if (isPinned[ni]) continue;
          const nL = nodeIndex(ix - 1, iy);
          const nR = nodeIndex(ix + 1, iy);
          const nD = nodeIndex(ix, iy - 1);
          const nU = nodeIndex(ix, iy + 1);
          const nLD = nodeIndex(ix - 1, iy - 1);
          const nRD = nodeIndex(ix + 1, iy - 1);
          const nRU = nodeIndex(ix + 1, iy + 1);
          const nLU = nodeIndex(ix - 1, iy + 1);

          // 8-neighbor area-friendly Laplacian average (cardinal weight 1.0, diagonal 0.25)
          const tx =
            (nodeX[nL] + nodeX[nR] + nodeX[nD] + nodeX[nU] +
              0.25 * (nodeX[nLD] + nodeX[nRD] + nodeX[nRU] + nodeX[nLU])) / 5.0;
          const ty =
            (nodeY[nL] + nodeY[nR] + nodeY[nD] + nodeY[nU] +
              0.25 * (nodeY[nLD] + nodeY[nRD] + nodeY[nRU] + nodeY[nLU])) / 5.0;
          const candX = nodeX[ni] + omega * (tx - nodeX[ni]);
          const candY = nodeY[ni] + omega * (ty - nodeY[ni]);
          if (isMoveSafe(ix, iy, candX, candY)) {
            nodeX[ni] = candX;
            nodeY[ni] = candY;
          }
        }
      }
    }
  };

  // Step A: Select unique closest free interior node for each anchor bolt
  const anchorNodeMap = new Int32Array(anchors.length).fill(-1);
  const snappedGridCoords: Array<{ ai: number; ix: number; iy: number; ni: number; tx: number; ty: number }> = [];
  const usedAnchorNodes = new Uint8Array(nNodes);

  for (let ai = 0; ai < anchors.length; ai++) {
    const ax = Math.max(-N / 2 + 12, Math.min(N / 2 - 12, anchors[ai].xMm));
    const ay = Math.max(-B / 2 + 12, Math.min(B / 2 - 12, anchors[ai].yMm));
    let bestDist = Infinity;
    let bestIx = -1;
    let bestIy = -1;
    let bestNi = -1;
    for (let ix = 1; ix < nx; ix++) {
      for (let iy = 1; iy < ny; iy++) {
        const ni = nodeIndex(ix, iy);
        if (isPinned[ni] || usedAnchorNodes[ni]) continue;
        const d = Math.hypot(nodeX[ni] - ax, nodeY[ni] - ay);
        if (d < bestDist) {
          bestDist = d;
          bestIx = ix;
          bestIy = iy;
          bestNi = ni;
        }
      }
    }
    if (bestNi >= 0) {
      usedAnchorNodes[bestNi] = 1;
      isPinned[bestNi] = 1;
      anchorNodeMap[ai] = bestNi;
      snappedGridCoords.push({ ai, ix: bestIx, iy: bestIy, ni: bestNi, tx: ax, ty: ay });
    }
  }

  // Step B: Incrementally pull snapped anchor nodes to exact bolt coordinates with interleaved smoothing
  const pullSteps = 6;
  const origX = snappedGridCoords.map((s) => nodeX[s.ni]);
  const origY = snappedGridCoords.map((s) => nodeY[s.ni]);
  for (let st = 1; st <= pullSteps; st++) {
    const frac = st / pullSteps;
    for (let k = 0; k < snappedGridCoords.length; k++) {
      const s = snappedGridCoords[k];
      const cx = origX[k] + frac * (s.tx - origX[k]);
      const cy = origY[k] + frac * (s.ty - origY[k]);
      if (isMoveSafe(s.ix, s.iy, cx, cy)) {
        nodeX[s.ni] = cx;
        nodeY[s.ni] = cy;
      }
    }
    smoothInteriorPass(0.45, 2);
  }

  // Step C: Gentle circular cushion around each anchor node (produces midas-like curved quad flow around bolts)
  const rBoltRing = Math.max(0.95 * anchorDiaMm, 0.88 * Math.min(avgHx, avgHy));
  for (const s of snappedGridCoords) {
    const ax = nodeX[s.ni];
    const ay = nodeY[s.ni];
    const ringOffsets: Array<[number, number, number]> = [
      [-1, 0, 1.05], [1, 0, 1.05], [0, -1, 1.05], [0, 1, 1.05],
      [-1, -1, 0.98], [1, -1, 0.98], [1, 1, 0.98], [-1, 1, 0.98],
    ];
    for (const [dx, dy, factor] of ringOffsets) {
      const nix = s.ix + dx;
      const niy = s.iy + dy;
      if (nix <= 0 || nix >= nx || niy <= 0 || niy >= ny) continue;
      const nIdx = nodeIndex(nix, niy);
      if (isPinned[nIdx]) continue;
      const vx = nodeX[nIdx] - ax;
      const vy = nodeY[nIdx] - ay;
      const dist = Math.hypot(vx, vy);
      if (dist < 1e-4) continue;
      const targetR = rBoltRing * factor;
      // Gently morph 1-ring square toward an octagonal/circular ring around the anchor
      const desiredR = dist + 0.38 * (targetR - dist);
      const candX = ax + (vx / dist) * desiredR;
      const candY = ay + (vy / dist) * desiredR;
      if (isMoveSafe(nix, niy, candX, candY)) {
        nodeX[nIdx] = candX;
        nodeY[nIdx] = candY;
      }
    }
  }

  // Step D: Final smooth transition across interior elements while locking the 1-ring transition lightly
  smoothInteriorPass(0.38, 10);

  return { anchorNodeMap };
}

/**
 * 2D Isoparametric Mindlin-Reissner Q4 Plate FEM Solver
 * (Selective Reduced Integration: 2×2 bending, 1×1 reduced shear)
 *
 * Supports:
 * 1. Mesh topology:
 *    - 'smoothed_anchor': Anchor-conforming Laplacian-smoothed non-orthogonal Q4 mesh (midas Design+ style)
 *    - 'structured': Classic orthogonal Cartesian Q4 mesh
 * 2. Concrete contact model:
 *    - 'rigid_contact': Upward linear concrete pressure q(x,y) + anchor tensions on clamped column plate
 *    - 'winkler': Nonlinear compression-only Winkler concrete springs (ks) + tension-only anchor springs
 *      with exact 3-mode rigid-column global equilibrium (ΣFz = Pu, ΣMx = Mux, ΣMy = Muy)
 */
export function solveBasePlateFem2D(input: BasePlateFemInput): BasePlateFemResult {
  const {
    N,
    B,
    tpMm,
    colCategory,
    colOrientation,
    dAlongN,
    bAlongB,
    bearingC0,
    bearingCx,
    bearingCy,
    anchors,
    anchorTensionsKN,
    anchorDiaMm = 25,
    targetMeshSize = 30,
    meshType = 'smoothed_anchor',
    supportMode = 'rigid_contact',
    winklerKsNPerMm3 = 24.0,
    puN = 0,
    muxNmm = 0,
    muyNmm = 0,
    anchorAtMm2 = 400,
    anchorEmbedmentMm = 450,
    groutThicknessMm = 50,
  } = input;

  const E = 200000; // MPa (N/mm²)
  const nu = 0.3;
  const G = E / (2 * (1 + nu));
  const t = Math.max(tpMm, 6);

  // Constitutive matrices
  const D0 = (E * t * t * t) / (12 * (1 - nu * nu)); // N·mm
  const Db00 = D0;
  const Db01 = D0 * nu;
  const Db22 = D0 * ((1 - nu) / 2);
  const Ds = (5 / 6) * G * t; // N/mm = kN/m

  const halfN = N / 2;
  const halfB = B / 2;
  const halfD = Math.min(dAlongN / 2, halfN - 10);
  const halfBf = Math.min(bAlongB / 2, halfB - 10);

  // Build baseline structured axis divisions aligned with column wall/flange lines
  const xs = buildAxisGrid(halfN, [-halfD, 0, halfD], targetMeshSize);
  const ys = buildAxisGrid(halfB, [-halfBf, 0, halfBf], targetMeshSize);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const nNodesX = xs.length;
  const nNodesY = ys.length;
  const nNodes = nNodesX * nNodesY;
  const nElem = nx * ny;
  const nDof = nNodes * 3; // [w, bx, by] per node

  const nodeIndex = (ix: number, iy: number) => ix * nNodesY + iy;

  // Initialize node coordinates and identify steel column footprint clamped nodes
  const isNodeClamped = new Uint8Array(nNodes);
  const nodeX = new Float64Array(nNodes);
  const nodeY = new Float64Array(nNodes);
  const tol = 2.0;

  for (let ix = 0; ix < nNodesX; ix++) {
    const x = xs[ix];
    for (let iy = 0; iy < nNodesY; iy++) {
      const y = ys[iy];
      const ni = nodeIndex(ix, iy);
      nodeX[ni] = x;
      nodeY[ni] = y;
      let clamped = false;
      if (colCategory === 'BOX') {
        // Clamp only the 4 perimeter walls of the BOX column so the continuous base plate inside remains active
        const onWallX = Math.abs(Math.abs(x) - halfD) <= tol && Math.abs(y) <= halfBf + tol;
        const onWallY = Math.abs(Math.abs(y) - halfBf) <= tol && Math.abs(x) <= halfD + tol;
        clamped = onWallX || onWallY;
      } else if (colCategory === 'PIPE') {
        clamped = Math.hypot(x, y) <= halfD + tol;
      } else {
        if (colOrientation === 'Y') {
          const onFlange = Math.abs(Math.abs(y) - halfBf) <= tol && Math.abs(x) <= halfD + tol;
          const onWeb = Math.abs(x) <= tol && Math.abs(y) <= halfBf + tol;
          clamped = onFlange || onWeb;
        } else {
          const onFlange = Math.abs(Math.abs(x) - halfD) <= tol && Math.abs(y) <= halfBf + tol;
          const onWeb = Math.abs(y) <= tol && Math.abs(x) <= halfD + tol;
          clamped = onFlange || onWeb;
        }
      }
      if (clamped) isNodeClamped[ni] = 1;
    }
  }

  // Optionally morph into anchor-conforming Laplacian-smoothed Q4 mesh
  let anchorNodeMap: Int32Array | null = null;
  if (meshType === 'smoothed_anchor') {
    const resMesh = buildAnchorConformingMesh(
      nodeX,
      nodeY,
      nx,
      ny,
      isNodeClamped,
      anchors,
      anchorDiaMm,
      N,
      B
    );
    anchorNodeMap = resMesh.anchorNodeMap;
  }

  // Precompute element centroids and clamped element flags
  const elemCx = new Float64Array(nElem);
  const elemCy = new Float64Array(nElem);
  const clampedElem = new Uint8Array(nElem);
  for (let ex = 0; ex < nx; ex++) {
    for (let ey = 0; ey < ny; ey++) {
      const eIdx = ex * ny + ey;
      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);
      elemCx[eIdx] = 0.25 * (nodeX[n0] + nodeX[n1] + nodeX[n2] + nodeX[n3]);
      elemCy[eIdx] = 0.25 * (nodeY[n0] + nodeY[n1] + nodeY[n2] + nodeY[n3]);
      if (isNodeClamped[n0] && isNodeClamped[n1] && isNodeClamped[n2] && isNodeClamped[n3]) {
        clampedElem[eIdx] = 1;
      }
    }
  }

  // Isoparametric Q4 evaluator at (xi, eta) for arbitrary quad corners (xe, ye)
  const Nshape = new Float64Array(4);
  const dNdxi = new Float64Array(4);
  const dNdeta = new Float64Array(4);
  const dNdx = new Float64Array(4);
  const dNdy = new Float64Array(4);
  const xe = new Float64Array(4);
  const ye = new Float64Array(4);

  const evalIsoQ4 = (xi: number, eta: number): number => {
    const xm = 1 - xi;
    const xp = 1 + xi;
    const ym = 1 - eta;
    const yp = 1 + eta;

    Nshape[0] = 0.25 * xm * ym;
    Nshape[1] = 0.25 * xp * ym;
    Nshape[2] = 0.25 * xp * yp;
    Nshape[3] = 0.25 * xm * yp;

    dNdxi[0] = -0.25 * ym;
    dNdxi[1] = 0.25 * ym;
    dNdxi[2] = 0.25 * yp;
    dNdxi[3] = -0.25 * yp;

    dNdeta[0] = -0.25 * xm;
    dNdeta[1] = -0.25 * xp;
    dNdeta[2] = 0.25 * xp;
    dNdeta[3] = 0.25 * xm;

    const J00 = dNdxi[0] * xe[0] + dNdxi[1] * xe[1] + dNdxi[2] * xe[2] + dNdxi[3] * xe[3];
    const J01 = dNdxi[0] * ye[0] + dNdxi[1] * ye[1] + dNdxi[2] * ye[2] + dNdxi[3] * ye[3];
    const J10 = dNdeta[0] * xe[0] + dNdeta[1] * xe[1] + dNdeta[2] * xe[2] + dNdeta[3] * xe[3];
    const J11 = dNdeta[0] * ye[0] + dNdeta[1] * ye[1] + dNdeta[2] * ye[2] + dNdeta[3] * ye[3];

    let detJ = J00 * J11 - J01 * J10;
    if (detJ < 1e-6) detJ = 1e-6;
    const invDet = 1 / detJ;

    for (let a = 0; a < 4; a++) {
      dNdx[a] = (J11 * dNdxi[a] - J01 * dNdeta[a]) * invDet;
      dNdy[a] = (-J10 * dNdxi[a] + J00 * dNdeta[a]) * invDet;
    }
    return detJ;
  };

  const bw = (nNodesY + 2) * 3;
  const KplateBase = new Float64Array(nDof * bw);
  const Flinear = new Float64Array(nDof);

  const addKe = (targetBand: Float64Array, dofMap: number[], ke: Float64Array) => {
    for (let a = 0; a < 12; a++) {
      const gi = dofMap[a];
      for (let b = 0; b < 12; b++) {
        const gj = dofMap[b];
        if (gj >= gi) {
          const offset = gj - gi;
          if (offset < bw) {
            targetBand[gi * bw + offset] += ke[a * 12 + b];
          }
        }
      }
    }
  };

  const g2 = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const ke = new Float64Array(144);
  const Bb = new Float64Array(36);
  const Bs = new Float64Array(24);

  // Assemble base plate bending + shear stiffness (and linear bearing RHS for rigid_contact mode)
  for (let ex = 0; ex < nx; ex++) {
    for (let ey = 0; ey < ny; ey++) {
      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);

      xe[0] = nodeX[n0]; ye[0] = nodeY[n0];
      xe[1] = nodeX[n1]; ye[1] = nodeY[n1];
      xe[2] = nodeX[n2]; ye[2] = nodeY[n2];
      xe[3] = nodeX[n3]; ye[3] = nodeY[n3];

      const dofMap = [
        n0 * 3, n0 * 3 + 1, n0 * 3 + 2,
        n1 * 3, n1 * 3 + 1, n1 * 3 + 2,
        n2 * 3, n2 * 3 + 1, n2 * 3 + 2,
        n3 * 3, n3 * 3 + 1, n3 * 3 + 2,
      ];

      ke.fill(0);

      // 1. Bending stiffness (2×2 Gauss)
      for (let gx = 0; gx < 2; gx++) {
        for (let gy = 0; gy < 2; gy++) {
          const detJ = evalIsoQ4(g2[gx], g2[gy]);
          Bb.fill(0);
          for (let a = 0; a < 4; a++) {
            const c = a * 3;
            Bb[0 * 12 + c + 1] = dNdx[a];
            Bb[1 * 12 + c + 2] = dNdy[a];
            Bb[2 * 12 + c + 1] = dNdy[a];
            Bb[2 * 12 + c + 2] = dNdx[a];
          }
          for (let i = 0; i < 12; i++) {
            const b0 = Bb[i];
            const b1 = Bb[12 + i];
            const b2 = Bb[24 + i];
            const db0 = Db00 * b0 + Db01 * b1;
            const db1 = Db01 * b0 + Db00 * b1;
            const db2 = Db22 * b2;
            for (let j = i; j < 12; j++) {
              const val = (db0 * Bb[j] + db1 * Bb[12 + j] + db2 * Bb[24 + j]) * detJ;
              ke[i * 12 + j] += val;
              if (j !== i) ke[j * 12 + i] += val;
            }
          }

          const xGp =
            Nshape[0] * xe[0] + Nshape[1] * xe[1] + Nshape[2] * xe[2] + Nshape[3] * xe[3];
          const yGp =
            Nshape[0] * ye[0] + Nshape[1] * ye[1] + Nshape[2] * ye[2] + Nshape[3] * ye[3];
          const q = bearingC0 + bearingCx * xGp + bearingCy * yGp;
          if (q > 0) {
            for (let a = 0; a < 4; a++) {
              Flinear[dofMap[a * 3]] += Nshape[a] * q * detJ;
            }
          }
        }
      }

      // 2. Shear stiffness (1×1 reduced Gauss at element center, weight = 4)
      const detJ0 = evalIsoQ4(0, 0);
      Bs.fill(0);
      for (let a = 0; a < 4; a++) {
        const c = a * 3;
        Bs[0 * 12 + c + 0] = dNdx[a];
        Bs[0 * 12 + c + 1] = -Nshape[a];
        Bs[1 * 12 + c + 0] = dNdy[a];
        Bs[1 * 12 + c + 2] = -Nshape[a];
      }
      const wShear = 4 * detJ0 * Ds;
      for (let i = 0; i < 12; i++) {
        const s0 = Bs[i];
        const s1 = Bs[12 + i];
        for (let j = i; j < 12; j++) {
          const val = (s0 * Bs[j] + s1 * Bs[12 + j]) * wShear;
          ke[i * 12 + j] += val;
          if (j !== i) ke[j * 12 + i] += val;
        }
      }

      addKe(KplateBase, dofMap, ke);
    }
  }

  // Precompute anchor load distribution weights:
  // - In smoothed_anchor mode, anchor sits directly on its snapped node (plus gentle nut/washer share with 1-ring neighbors to avoid artificial point singularity)
  // - In structured mode, distribute over physical nut/washer patch
  const patchHalfMm = Math.max(0.9 * Math.max(anchorDiaMm, 16), 20);
  const patchSub = 4;
  const anchorPatches: Array<Array<{ ni: number; w: number }>> = anchors.map((anchor, ai) => {
    if (anchorNodeMap && anchorNodeMap[ai] >= 0) {
      const centerNi = anchorNodeMap[ai];
      const ix = Math.floor(centerNi / nNodesY);
      const iy = centerNi % nNodesY;
      const list: Array<{ ni: number; w: number }> = [{ ni: centerNi, w: 0.6 }];
      const cardinals = [
        nodeIndex(Math.max(0, ix - 1), iy),
        nodeIndex(Math.min(nx, ix + 1), iy),
        nodeIndex(ix, Math.max(0, iy - 1)),
        nodeIndex(ix, Math.min(ny, iy + 1)),
      ];
      for (const cn of cardinals) {
        list.push({ ni: cn, w: 0.1 });
      }
      return list;
    }

    const ax = Math.max(-halfN, Math.min(halfN, anchor.xMm));
    const ay = Math.max(-halfB, Math.min(halfB, anchor.yMm));
    const px1 = Math.max(-halfN, ax - patchHalfMm);
    const px2 = Math.min(halfN, ax + patchHalfMm);
    const py1 = Math.max(-halfB, ay - patchHalfMm);
    const py2 = Math.min(halfB, ay + patchHalfMm);
    const wSub = 1 / (patchSub * patchSub);
    const accum = new Map<number, number>();
    for (let sx = 0; sx < patchSub; sx++) {
      const px = px1 + ((sx + 0.5) / patchSub) * (px2 - px1);
      const ex = findGridCell(xs, px);
      const hx = xs[ex + 1] - xs[ex];
      const xi = ((px - xs[ex]) / Math.max(hx, 1e-6)) * 2 - 1;
      for (let sy = 0; sy < patchSub; sy++) {
        const py = py1 + ((sy + 0.5) / patchSub) * (py2 - py1);
        const ey = findGridCell(ys, py);
        const hy = ys[ey + 1] - ys[ey];
        const eta = ((py - ys[ey]) / Math.max(hy, 1e-6)) * 2 - 1;

        const n0 = nodeIndex(ex, ey);
        const n1 = nodeIndex(ex + 1, ey);
        const n2 = nodeIndex(ex + 1, ey + 1);
        const n3 = nodeIndex(ex, ey + 1);
        const ws = [
          0.25 * (1 - xi) * (1 - eta) * wSub,
          0.25 * (1 + xi) * (1 - eta) * wSub,
          0.25 * (1 + xi) * (1 + eta) * wSub,
          0.25 * (1 - xi) * (1 + eta) * wSub,
        ];
        const ns = [n0, n1, n2, n3];
        for (let k = 0; k < 4; k++) {
          if (ws[k] > 1e-9) {
            accum.set(ns[k], (accum.get(ns[k]) ?? 0) + ws[k]);
          }
        }
      }
    }
    return Array.from(accum.entries()).map(([ni, w]) => ({ ni, w }));
  });

  // Helper to solve rigid-contact baseline
  const solveRigidContact = (): Float64Array => {
    const K = new Float64Array(KplateBase);
    const F = new Float64Array(Flinear);
    for (let ai = 0; ai < anchors.length; ai++) {
      const tKN = anchorTensionsKN[ai] ?? 0;
      if (tKN <= 1e-6) continue;
      const fTotalN = -tKN * 1000;
      for (const { ni, w } of anchorPatches[ai]) {
        F[ni * 3] += w * fTotalN;
      }
    }
    for (let ni = 0; ni < nNodes; ni++) {
      if (!isNodeClamped[ni]) continue;
      for (let d = 0; d < 3; d++) {
        const dof = ni * 3 + d;
        const iStart = Math.max(0, dof - bw + 1);
        for (let i = iStart; i < dof; i++) {
          K[i * bw + (dof - i)] = 0;
        }
        const maxOff = Math.min(bw, nDof - dof);
        for (let off = 1; off < maxOff; off++) {
          K[dof * bw + off] = 0;
        }
        K[dof * bw] = 1.0;
        F[dof] = 0;
      }
    }
    factorizeBandCholesky(K, nDof, bw);
    return solveBandCholesky(K, F, nDof, bw);
  };

  let U: Float64Array;
  const qMpa = new Float32Array(nElem);
  let winklerIterations = 0;
  let winklerQMaxMpa = 0;
  let rigidDelta0 = 0;
  let rigidAlphaX = 0;
  let rigidAlphaY = 0;

  if (supportMode === 'winkler' && (Math.abs(puN) + Math.abs(muxNmm) + Math.abs(muyNmm) > 1e-3)) {
    const ks = Math.max(winklerKsNPerMm3, 0.5); // N/mm³
    const leffAnchor = Math.max(0.5 * anchorEmbedmentMm + t + groutThicknessMm, 8 * anchorDiaMm);
    const kaAnchor = (E * Math.max(anchorAtMm2, 50)) / leffAnchor; // N/mm

    // Precompute lumped soil area and consistent 4x4 soil stiffness for each element
    const elemSoilK = new Float64Array(nElem * 16);
    const elemArea = new Float64Array(nElem);
    for (let ex = 0; ex < nx; ex++) {
      for (let ey = 0; ey < ny; ey++) {
        const eIdx = ex * ny + ey;
        const n0 = nodeIndex(ex, ey);
        const n1 = nodeIndex(ex + 1, ey);
        const n2 = nodeIndex(ex + 1, ey + 1);
        const n3 = nodeIndex(ex, ey + 1);
        xe[0] = nodeX[n0]; ye[0] = nodeY[n0];
        xe[1] = nodeX[n1]; ye[1] = nodeY[n1];
        xe[2] = nodeX[n2]; ye[2] = nodeY[n2];
        xe[3] = nodeX[n3]; ye[3] = nodeY[n3];

        let area = 0;
        const base = eIdx * 16;
        for (let gx = 0; gx < 2; gx++) {
          for (let gy = 0; gy < 2; gy++) {
            const detJ = evalIsoQ4(g2[gx], g2[gy]);
            area += detJ;
            const wKs = ks * detJ;
            for (let a = 0; a < 4; a++) {
              for (let b = 0; b < 4; b++) {
                elemSoilK[base + a * 4 + b] += wKs * Nshape[a] * Nshape[b];
              }
            }
          }
        }
        elemArea[eIdx] = area;
      }
    }

    // Active set initialization from linear contact estimate
    const elemActive = new Uint8Array(nElem);
    const anchorActive = new Uint8Array(anchors.length);
    let anyActiveElem = false;
    for (let eIdx = 0; eIdx < nElem; eIdx++) {
      const qInit = bearingC0 + bearingCx * elemCx[eIdx] + bearingCy * elemCy[eIdx];
      if (qInit >= 0) {
        elemActive[eIdx] = 1;
        anyActiveElem = true;
      }
    }
    if (!anyActiveElem && puN >= 0) elemActive.fill(1);
    for (let ai = 0; ai < anchors.length; ai++) {
      if ((anchorTensionsKN[ai] ?? 0) > 1e-3 || puN < 0) {
        anchorActive[ai] = 1;
      }
    }

    // Build clamped DOF list & unit rigid-body mode vectors once
    const clampedDofs: number[] = [];
    const uPresc0 = new Float64Array(nDof); // δ0 = 1: w=-1, bx=0, by=0
    const uPresc1 = new Float64Array(nDof); // αx = 1: w=-x, bx=-1, by=0
    const uPresc2 = new Float64Array(nDof); // αy = 1: w=-y, bx=0, by=-1
    for (let ni = 0; ni < nNodes; ni++) {
      if (!isNodeClamped[ni]) continue;
      const d0 = ni * 3;
      clampedDofs.push(d0, d0 + 1, d0 + 2);
      uPresc0[d0] = -1;
      uPresc1[d0] = -nodeX[ni];
      uPresc1[d0 + 1] = -1;
      uPresc2[d0] = -nodeY[ni];
      uPresc2[d0 + 2] = -1;
    }

    let solvedWinklerU: Float64Array | null = null;
    const maxWinklerIter = 12;

    for (let iter = 1; iter <= maxWinklerIter; iter++) {
      winklerIterations = iter;
      const K = new Float64Array(KplateBase);

      // Add active compression-only concrete Winkler springs
      for (let ex = 0; ex < nx; ex++) {
        for (let ey = 0; ey < ny; ey++) {
          const eIdx = ex * ny + ey;
          if (!elemActive[eIdx]) continue;
          const ns = [
            nodeIndex(ex, ey) * 3,
            nodeIndex(ex + 1, ey) * 3,
            nodeIndex(ex + 1, ey + 1) * 3,
            nodeIndex(ex, ey + 1) * 3,
          ];
          const base = eIdx * 16;
          for (let a = 0; a < 4; a++) {
            const gi = ns[a];
            for (let b = 0; b < 4; b++) {
              const gj = ns[b];
              if (gj >= gi) {
                const off = gj - gi;
                if (off < bw) K[gi * bw + off] += elemSoilK[base + a * 4 + b];
              }
            }
          }
        }
      }

      // Add active tension-only anchor axial springs
      for (let ai = 0; ai < anchors.length; ai++) {
        if (!anchorActive[ai]) continue;
        const patch = anchorPatches[ai];
        for (let p = 0; p < patch.length; p++) {
          const dof = patch[p].ni * 3;
          K[dof * bw] += kaAnchor * patch[p].w;
        }
      }

      // Build 3 exact Dirichlet RHS vectors before zeroing clamped rows/columns
      const rhs0 = new Float64Array(nDof);
      const rhs1 = new Float64Array(nDof);
      const rhs2 = new Float64Array(nDof);

      for (const cd of clampedDofs) {
        const v0 = uPresc0[cd];
        const v1 = uPresc1[cd];
        const v2 = uPresc2[cd];
        // Upper entries (rows i < cd)
        const iStart = Math.max(0, cd - bw + 1);
        for (let i = iStart; i < cd; i++) {
          const kVal = K[i * bw + (cd - i)];
          if (kVal !== 0) {
            if (v0 !== 0) rhs0[i] -= kVal * v0;
            if (v1 !== 0) rhs1[i] -= kVal * v1;
            if (v2 !== 0) rhs2[i] -= kVal * v2;
            K[i * bw + (cd - i)] = 0;
          }
        }
        // Lower entries (columns j > cd stored in row cd)
        const maxOff = Math.min(bw, nDof - cd);
        for (let off = 1; off < maxOff; off++) {
          const kVal = K[cd * bw + off];
          if (kVal !== 0) {
            const j = cd + off;
            if (v0 !== 0) rhs0[j] -= kVal * v0;
            if (v1 !== 0) rhs1[j] -= kVal * v1;
            if (v2 !== 0) rhs2[j] -= kVal * v2;
            K[cd * bw + off] = 0;
          }
        }
        K[cd * bw] = 1.0;
      }

      // Prescribe clamped values on RHS
      for (const cd of clampedDofs) {
        rhs0[cd] = uPresc0[cd];
        rhs1[cd] = uPresc1[cd];
        rhs2[cd] = uPresc2[cd];
      }

      factorizeBandCholesky(K, nDof, bw);
      const U0 = solveBandCholesky(K, rhs0, nDof, bw);
      const U1 = solveBandCholesky(K, rhs1, nDof, bw);
      const U2 = solveBandCholesky(K, rhs2, nDof, bw);

      // Integrate generalized concrete + anchor reactions for each unit mode -> 3×3 matrix R
      const modes = [U0, U1, U2];
      const R = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];

      for (let m = 0; m < 3; m++) {
        const Um = modes[m];
        let rp = 0;
        let sumXFz = 0; // Σ(x · Rz) -> balances +Muy (+X受壓 / -X受拉)
        let sumYFz = 0; // Σ(y · Rz) -> balances -Mux (+Mux => -Y受壓 / +Y受拉)

        for (let ex = 0; ex < nx; ex++) {
          for (let ey = 0; ey < ny; ey++) {
            const eIdx = ex * ny + ey;
            if (!elemActive[eIdx]) continue;
            const n0 = nodeIndex(ex, ey);
            const n1 = nodeIndex(ex + 1, ey);
            const n2 = nodeIndex(ex + 1, ey + 1);
            const n3 = nodeIndex(ex, ey + 1);
            const wm = 0.25 * (Um[n0 * 3] + Um[n1 * 3] + Um[n2 * 3] + Um[n3 * 3]);
            const fSoil = -ks * wm * elemArea[eIdx]; // upward force (+) when w < 0
            rp += fSoil;
            sumXFz += fSoil * elemCx[eIdx];
            sumYFz += fSoil * elemCy[eIdx];
          }
        }

        for (let ai = 0; ai < anchors.length; ai++) {
          if (!anchorActive[ai]) continue;
          const patch = anchorPatches[ai];
          let wa = 0;
          for (let p = 0; p < patch.length; p++) {
            wa += patch[p].w * Um[patch[p].ni * 3];
          }
          const tAnchor = kaAnchor * wa; // downward tension (+) when w > 0
          rp -= tAnchor;
          sumXFz -= tAnchor * anchors[ai].xMm;
          sumYFz -= tAnchor * anchors[ai].yMm;
        }

        R[0][m] = rp;
        R[1][m] = sumXFz;
        R[2][m] = sumYFz;
      }

      // Match 2D plan view & solveBiaxialBasePlate Right-Hand Rule:
      // ΣRz = +Pu, Σ(x·Rz) = +Muy, Σ(y·Rz) = -Mux
      const coeffs = solve3x3(R, [puN, muyNmm, -muxNmm]);
      if (!coeffs) {
        solvedWinklerU = null;
        break;
      }
      const [c0, c1, c2] = coeffs;
      rigidDelta0 = c0;
      rigidAlphaX = c1;
      rigidAlphaY = c2;

      const Ucand = new Float64Array(nDof);
      for (let i = 0; i < nDof; i++) {
        Ucand[i] = c0 * U0[i] + c1 * U1[i] + c2 * U2[i];
      }
      solvedWinklerU = Ucand;

      // Update unilateral contact active sets
      let changes = 0;
      for (let ex = 0; ex < nx; ex++) {
        for (let ey = 0; ey < ny; ey++) {
          const eIdx = ex * ny + ey;
          const n0 = nodeIndex(ex, ey);
          const n1 = nodeIndex(ex + 1, ey);
          const n2 = nodeIndex(ex + 1, ey + 1);
          const n3 = nodeIndex(ex, ey + 1);
          const wc = 0.25 * (Ucand[n0 * 3] + Ucand[n1 * 3] + Ucand[n2 * 3] + Ucand[n3 * 3]);
          const nextAct = wc < -1e-9 ? 1 : 0;
          if (nextAct !== elemActive[eIdx]) {
            elemActive[eIdx] = nextAct;
            changes++;
          }
        }
      }
      for (let ai = 0; ai < anchors.length; ai++) {
        const patch = anchorPatches[ai];
        let wa = 0;
        for (let p = 0; p < patch.length; p++) {
          wa += patch[p].w * Ucand[patch[p].ni * 3];
        }
        const nextAct = wa > 1e-9 ? 1 : 0;
        if (nextAct !== anchorActive[ai]) {
          anchorActive[ai] = nextAct;
          changes++;
        }
      }

      if (changes === 0) break;
    }

    if (solvedWinklerU) {
      U = solvedWinklerU;
      for (let ex = 0; ex < nx; ex++) {
        for (let ey = 0; ey < ny; ey++) {
          const eIdx = ex * ny + ey;
          const n0 = nodeIndex(ex, ey);
          const n1 = nodeIndex(ex + 1, ey);
          const n2 = nodeIndex(ex + 1, ey + 1);
          const n3 = nodeIndex(ex, ey + 1);
          const wc = 0.25 * (U[n0 * 3] + U[n1 * 3] + U[n2 * 3] + U[n3 * 3]);
          const qVal = Math.max(-ks * wc, 0);
          qMpa[eIdx] = qVal;
          if (qVal > winklerQMaxMpa) winklerQMaxMpa = qVal;
        }
      }
    } else {
      U = solveRigidContact();
      for (let eIdx = 0; eIdx < nElem; eIdx++) {
        qMpa[eIdx] = Math.max(bearingC0 + bearingCx * elemCx[eIdx] + bearingCy * elemCy[eIdx], 0);
      }
    }
  } else {
    U = solveRigidContact();
    for (let eIdx = 0; eIdx < nElem; eIdx++) {
      qMpa[eIdx] = Math.max(bearingC0 + bearingCx * elemCx[eIdx] + bearingCy * elemCy[eIdx], 0);
    }
  }

  // Max relative plate bending deflection (subtracting rigid column settlement in Winkler mode)
  let maxDeflectionMm = 0;
  for (let ni = 0; ni < nNodes; ni++) {
    const wRigid =
      supportMode === 'winkler'
        ? -rigidDelta0 - rigidAlphaX * nodeX[ni] - rigidAlphaY * nodeY[ni]
        : 0;
    const wRel = Math.abs(U[ni * 3] - wRigid);
    if (wRel > maxDeflectionMm) maxDeflectionMm = wRel;
  }

  // 6. Recover plate bending moments Mxx, Myy, Mxy (kN·m/m at 2×2 Gauss)
  //    and transverse shear forces Vxx, Vyy (kN/m at 1×1 reduced shear center)
  //    using true isoparametric Q4 derivatives (invariant to rigid-body settlement).
  const mxxRaw = new Float32Array(nElem);
  const myyRaw = new Float32Array(nElem);
  const mxyRaw = new Float32Array(nElem);
  const vxxRaw = new Float32Array(nElem);
  const vyyRaw = new Float32Array(nElem);
  const wMm = new Float32Array(nElem);

  for (let ex = 0; ex < nx; ex++) {
    for (let ey = 0; ey < ny; ey++) {
      const eIdx = ex * ny + ey;
      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);

      const w0 = U[n0 * 3];
      const w1 = U[n1 * 3];
      const w2 = U[n2 * 3];
      const w3 = U[n3 * 3];
      const wRigidC =
        supportMode === 'winkler'
          ? -rigidDelta0 - rigidAlphaX * elemCx[eIdx] - rigidAlphaY * elemCy[eIdx]
          : 0;
      wMm[eIdx] = 0.25 * (w0 + w1 + w2 + w3) - wRigidC;

      if (clampedElem[eIdx]) continue;

      xe[0] = nodeX[n0]; ye[0] = nodeY[n0];
      xe[1] = nodeX[n1]; ye[1] = nodeY[n1];
      xe[2] = nodeX[n2]; ye[2] = nodeY[n2];
      xe[3] = nodeX[n3]; ye[3] = nodeY[n3];

      const bx0 = U[n0 * 3 + 1];
      const by0 = U[n0 * 3 + 2];
      const bx1 = U[n1 * 3 + 1];
      const by1 = U[n1 * 3 + 2];
      const bx2 = U[n2 * 3 + 1];
      const by2 = U[n2 * 3 + 2];
      const bx3 = U[n3 * 3 + 1];
      const by3 = U[n3 * 3 + 2];

      let sumMxx = 0;
      let sumMyy = 0;
      let sumMxy = 0;

      for (let gx = 0; gx < 2; gx++) {
        for (let gy = 0; gy < 2; gy++) {
          evalIsoQ4(g2[gx], g2[gy]);
          const kxx = dNdx[0] * bx0 + dNdx[1] * bx1 + dNdx[2] * bx2 + dNdx[3] * bx3;
          const kyy = dNdy[0] * by0 + dNdy[1] * by1 + dNdy[2] * by2 + dNdy[3] * by3;
          const kxy =
            dNdy[0] * bx0 + dNdx[0] * by0 +
            dNdy[1] * bx1 + dNdx[1] * by1 +
            dNdy[2] * bx2 + dNdx[2] * by2 +
            dNdy[3] * bx3 + dNdx[3] * by3;
          sumMxx += -(Db00 * kxx + Db01 * kyy) / 1000;
          sumMyy += -(Db01 * kxx + Db00 * kyy) / 1000;
          sumMxy += -(Db22 * kxy) / 1000;
        }
      }

      mxxRaw[eIdx] = 0.25 * sumMxx;
      myyRaw[eIdx] = 0.25 * sumMyy;
      mxyRaw[eIdx] = 0.25 * sumMxy;

      // 1×1 reduced shear integration at element center
      evalIsoQ4(0, 0);
      const gammaXz =
        (dNdx[0] * w0 + dNdx[1] * w1 + dNdx[2] * w2 + dNdx[3] * w3) -
        (Nshape[0] * bx0 + Nshape[1] * bx1 + Nshape[2] * bx2 + Nshape[3] * bx3);
      const gammaYz =
        (dNdy[0] * w0 + dNdy[1] * w1 + dNdy[2] * w2 + dNdy[3] * w3) -
        (Nshape[0] * by0 + Nshape[1] * by1 + Nshape[2] * by2 + Nshape[3] * by3);
      vxxRaw[eIdx] = -Ds * gammaXz;
      vyyRaw[eIdx] = -Ds * gammaYz;
    }
  }

  // Standard FEM nodal-averaged bending moments and shears across adjacent free elements
  const nodeSumMxx = new Float64Array(nNodes);
  const nodeSumMyy = new Float64Array(nNodes);
  const nodeSumMxy = new Float64Array(nNodes);
  const nodeSumVxx = new Float64Array(nNodes);
  const nodeSumVyy = new Float64Array(nNodes);
  const nodeCnt = new Int32Array(nNodes);

  for (let ex = 0; ex < nx; ex++) {
    for (let ey = 0; ey < ny; ey++) {
      const eIdx = ex * ny + ey;
      if (clampedElem[eIdx]) continue;
      const mx = mxxRaw[eIdx];
      const my = myyRaw[eIdx];
      const mxy = mxyRaw[eIdx];
      const vx = vxxRaw[eIdx];
      const vy = vyyRaw[eIdx];
      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);
      nodeSumMxx[n0] += mx; nodeSumMyy[n0] += my; nodeSumMxy[n0] += mxy; nodeSumVxx[n0] += vx; nodeSumVyy[n0] += vy; nodeCnt[n0]++;
      nodeSumMxx[n1] += mx; nodeSumMyy[n1] += my; nodeSumMxy[n1] += mxy; nodeSumVxx[n1] += vx; nodeSumVyy[n1] += vy; nodeCnt[n1]++;
      nodeSumMxx[n2] += mx; nodeSumMyy[n2] += my; nodeSumMxy[n2] += mxy; nodeSumVxx[n2] += vx; nodeSumVyy[n2] += vy; nodeCnt[n2]++;
      nodeSumMxx[n3] += mx; nodeSumMyy[n3] += my; nodeSumMxy[n3] += mxy; nodeSumVxx[n3] += vx; nodeSumVyy[n3] += vy; nodeCnt[n3]++;
    }
  }

  const nodeAvgMxx = new Float64Array(nNodes);
  const nodeAvgMyy = new Float64Array(nNodes);
  const nodeAvgMxy = new Float64Array(nNodes);
  const nodeAvgVxx = new Float64Array(nNodes);
  const nodeAvgVyy = new Float64Array(nNodes);

  let nodalMxxMax = 0;
  let nodalMyyMax = 0;
  let nodalMxyMax = 0;
  let nodalMPrincMax = 0;
  let nodalMCompMax = 0;
  let nodalMTensMax = 0;
  let nodalVxxMax = 0;
  let nodalVyyMax = 0;

  const peakNodeX: BasePlateFemPeakPoint = { val: 0, xMm: 0, yMm: 0, minVal: Infinity, maxVal: -Infinity };
  const peakNodeY: BasePlateFemPeakPoint = { val: 0, xMm: 0, yMm: 0, minVal: Infinity, maxVal: -Infinity };
  const peakNodeXY: BasePlateFemPeakPoint = { val: 0, xMm: 0, yMm: 0, minVal: Infinity, maxVal: -Infinity };
  const peakNodeVx: BasePlateFemPeakPoint = { val: 0, xMm: 0, yMm: 0, minVal: Infinity, maxVal: -Infinity };
  const peakNodeVy: BasePlateFemPeakPoint = { val: 0, xMm: 0, yMm: 0, minVal: Infinity, maxVal: -Infinity };

  for (let ni = 0; ni < nNodes; ni++) {
    const c = nodeCnt[ni];
    if (c <= 0) continue;
    const mx = nodeSumMxx[ni] / c;
    const my = nodeSumMyy[ni] / c;
    const mxy = nodeSumMxy[ni] / c;
    const vx = nodeSumVxx[ni] / c;
    const vy = nodeSumVyy[ni] / c;
    nodeAvgMxx[ni] = mx;
    nodeAvgMyy[ni] = my;
    nodeAvgMxy[ni] = mxy;
    nodeAvgVxx[ni] = vx;
    nodeAvgVyy[ni] = vy;

    if (mx < peakNodeX.minVal) peakNodeX.minVal = mx;
    if (mx > peakNodeX.maxVal) peakNodeX.maxVal = mx;
    if (Math.abs(mx) > Math.abs(peakNodeX.val)) {
      peakNodeX.val = mx;
      peakNodeX.xMm = nodeX[ni];
      peakNodeX.yMm = nodeY[ni];
    }

    if (my < peakNodeY.minVal) peakNodeY.minVal = my;
    if (my > peakNodeY.maxVal) peakNodeY.maxVal = my;
    if (Math.abs(my) > Math.abs(peakNodeY.val)) {
      peakNodeY.val = my;
      peakNodeY.xMm = nodeX[ni];
      peakNodeY.yMm = nodeY[ni];
    }

    if (mxy < peakNodeXY.minVal) peakNodeXY.minVal = mxy;
    if (mxy > peakNodeXY.maxVal) peakNodeXY.maxVal = mxy;
    if (Math.abs(mxy) > Math.abs(peakNodeXY.val)) {
      peakNodeXY.val = mxy;
      peakNodeXY.xMm = nodeX[ni];
      peakNodeXY.yMm = nodeY[ni];
    }

    if (vx < peakNodeVx.minVal) peakNodeVx.minVal = vx;
    if (vx > peakNodeVx.maxVal) peakNodeVx.maxVal = vx;
    if (Math.abs(vx) > Math.abs(peakNodeVx.val)) {
      peakNodeVx.val = vx;
      peakNodeVx.xMm = nodeX[ni];
      peakNodeVx.yMm = nodeY[ni];
    }

    if (vy < peakNodeVy.minVal) peakNodeVy.minVal = vy;
    if (vy > peakNodeVy.maxVal) peakNodeVy.maxVal = vy;
    if (Math.abs(vy) > Math.abs(peakNodeVy.val)) {
      peakNodeVy.val = vy;
      peakNodeVy.xMm = nodeX[ni];
      peakNodeVy.yMm = nodeY[ni];
    }

    const ax = Math.abs(mx);
    const ay = Math.abs(my);
    const axy = Math.abs(mxy);
    const avx = Math.abs(vx);
    const avy = Math.abs(vy);
    if (ax > nodalMxxMax) nodalMxxMax = ax;
    if (ay > nodalMyyMax) nodalMyyMax = ay;
    if (axy > nodalMxyMax) nodalMxyMax = axy;
    if (avx > nodalVxxMax) nodalVxxMax = avx;
    if (avy > nodalVyyMax) nodalVyyMax = avy;

    const avg = 0.5 * (mx + my);
    const rad = Math.hypot(0.5 * (mx - my), mxy);
    const mP = Math.max(Math.abs(avg + rad), Math.abs(avg - rad));
    if (mP > nodalMPrincMax) nodalMPrincMax = mP;

    const inComp =
      supportMode === 'winkler'
        ? U[ni * 3] <= 0
        : bearingC0 + bearingCx * nodeX[ni] + bearingCy * nodeY[ni] >= 0;
    const mLocal = Math.max(ax, ay);
    if (inComp) {
      if (mLocal > nodalMCompMax) nodalMCompMax = mLocal;
    } else {
      if (mLocal > nodalMTensMax) nodalMTensMax = mLocal;
    }
  }

  for (const pk of [peakNodeX, peakNodeY, peakNodeXY, peakNodeVx, peakNodeVy]) {
    if (!Number.isFinite(pk.minVal)) pk.minVal = 0;
    if (!Number.isFinite(pk.maxVal)) pk.maxVal = 0;
  }

  // Element-level nodal-averaged fields for contour visualization
  const mxxNodalAvg = new Float32Array(nElem);
  const myyNodalAvg = new Float32Array(nElem);
  const mxyNodalAvg = new Float32Array(nElem);
  const vxxNodalAvg = new Float32Array(nElem);
  const vyyNodalAvg = new Float32Array(nElem);
  for (let ex = 0; ex < nx; ex++) {
    for (let ey = 0; ey < ny; ey++) {
      const eIdx = ex * ny + ey;
      if (clampedElem[eIdx]) continue;
      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);
      mxxNodalAvg[eIdx] = 0.25 * (nodeAvgMxx[n0] + nodeAvgMxx[n1] + nodeAvgMxx[n2] + nodeAvgMxx[n3]);
      myyNodalAvg[eIdx] = 0.25 * (nodeAvgMyy[n0] + nodeAvgMyy[n1] + nodeAvgMyy[n2] + nodeAvgMyy[n3]);
      mxyNodalAvg[eIdx] = 0.25 * (nodeAvgMxy[n0] + nodeAvgMxy[n1] + nodeAvgMxy[n2] + nodeAvgMxy[n3]);
      vxxNodalAvg[eIdx] = 0.25 * (nodeAvgVxx[n0] + nodeAvgVxx[n1] + nodeAvgVxx[n2] + nodeAvgVxx[n3]);
      vyyNodalAvg[eIdx] = 0.25 * (nodeAvgVyy[n0] + nodeAvgVyy[n1] + nodeAvgVyy[n2] + nodeAvgVyy[n3]);
    }
  }

  const contour: BasePlateFemContourGrid = {
    nx,
    ny,
    xs,
    ys,
    nodeX: Float32Array.from(nodeX),
    nodeY: Float32Array.from(nodeY),
    mxxRaw,
    myyRaw,
    mxyRaw,
    vxxRaw,
    vyyRaw,
    mxxNodalAvg,
    myyNodalAvg,
    mxyNodalAvg,
    vxxNodalAvg,
    vyyNodalAvg,
    qMpa,
    wMm,
    clampedElem,
    peaks: {
      mxxRaw: computeFieldPeak(mxxRaw, clampedElem, elemCx, elemCy, nElem, true),
      myyRaw: computeFieldPeak(myyRaw, clampedElem, elemCx, elemCy, nElem, true),
      mxyRaw: computeFieldPeak(mxyRaw, clampedElem, elemCx, elemCy, nElem, true),
      vxxRaw: computeFieldPeak(vxxRaw, clampedElem, elemCx, elemCy, nElem, true),
      vyyRaw: computeFieldPeak(vyyRaw, clampedElem, elemCx, elemCy, nElem, true),
      mxxNodalAvg: peakNodeX,
      myyNodalAvg: peakNodeY,
      mxyNodalAvg: peakNodeXY,
      vxxNodalAvg: peakNodeVx,
      vyyNodalAvg: peakNodeVy,
      qMpa: computeFieldPeak(qMpa, clampedElem, elemCx, elemCy, nElem, false),
      wMm: computeFieldPeak(wMm, clampedElem, elemCx, elemCy, nElem, false),
    },
  };

  return {
    mxxMaxKNmPerM: nodalMxxMax,
    myyMaxKNmPerM: nodalMyyMax,
    mxyMaxKNmPerM: nodalMxyMax,
    mPrincipalMaxKNmPerM: nodalMPrincMax,
    mDesignKNmPerM: Math.max(nodalMxxMax, nodalMyyMax),
    mCompMaxKNmPerM: nodalMCompMax,
    mTensMaxKNmPerM: nodalMTensMax,
    vxxMaxKNPerM: nodalVxxMax,
    vyyMaxKNPerM: nodalVyyMax,
    maxDeflectionMm,
    meshNx: nx,
    meshNy: ny,
    meshType,
    supportMode,
    winklerKsNPerMm3: supportMode === 'winkler' ? Math.max(winklerKsNPerMm3, 0.5) : 0,
    winklerIterations,
    winklerQMaxMpa: supportMode === 'winkler' ? winklerQMaxMpa : Math.max(bearingC0, 0),
    contour,
  };
}
