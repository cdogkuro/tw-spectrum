import type {
  BasePlateColumnOrientation,
  CustomAnchorCoord,
  SteelSectionCategory,
} from '../types/steel';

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
  /** Nominal anchor bolt diameter da (mm), used for physical nut/washer bearing patch */
  anchorDiaMm?: number;
  /** Target element count per axis (16, 32, or 64; default 64) */
  targetMeshSize?: 16 | 32 | 64;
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
  /** Max plate vertical deflection |w| (mm) */
  maxDeflectionMm: number;
  /** Mesh dimensions (elements along X × Y) */
  meshNx: number;
  meshNy: number;
}

/** Build sorted non-uniform 1D grid coordinates with exact target element count aligned to key structural lines */
function buildAxisGrid(halfSpan: number, keyPoints: number[], targetElements = 64): number[] {
  const uniqueKeys: number[] = [-halfSpan, halfSpan];
  for (const kp of keyPoints) {
    if (kp > -halfSpan + 8 && kp < halfSpan - 8) {
      uniqueKeys.push(kp);
    }
  }
  uniqueKeys.sort((a, b) => a - b);

  // Deduplicate close keys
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

  // Adjust segment element counts to match targetElements exactly while minimizing element-size disparity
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

/**
 * 2D Mindlin-Reissner Q4 Plate FEM Solver (Selective Reduced Integration: 2×2 bending, 1×1 shear)
 * Base plate 2D plate FEM thickness analysis:
 * - Plate supported (clamped) along the steel column cross-section footprint (H-flanges/web, BOX walls, PIPE circle)
 * - Loaded by upward linear concrete bearing stress q(x,y) = max(c0 + cx·x + cy·y, 0)
 *   and downward point anchor tensions -Ti at each anchor coordinate (xi, yi)
 * - Outputs peak unit-width plate bending moments Mxx, Myy, Mxy, M_principal (kN·m/m)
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
    anchorDiaMm = 36,
    targetMeshSize = 64,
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
  const Ds = (5 / 6) * G * t; // N/mm

  const halfN = N / 2;
  const halfB = B / 2;
  const halfD = Math.min(dAlongN / 2, halfN - 10);
  const halfBf = Math.min(bAlongB / 2, halfB - 10);

  // Build non-uniform mesh explicitly aligned with column wall/flange lines
  const xs = buildAxisGrid(halfN, [-halfD, 0, halfD], targetMeshSize);
  const ys = buildAxisGrid(halfB, [-halfBf, 0, halfBf], targetMeshSize);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const nNodesX = xs.length;
  const nNodesY = ys.length;
  const nNodes = nNodesX * nNodesY;
  const nDof = nNodes * 3; // [w, bx, by] per node

  // Banded symmetric storage (lower/upper half-band): row-major band[i * bw + (j - i)] for j >= i
  const bw = (nNodesY + 2) * 3;
  const Kband = new Float64Array(nDof * bw);
  const F = new Float64Array(nDof);

  const nodeIndex = (ix: number, iy: number) => ix * nNodesY + iy;

  const addKe = (dofMap: number[], ke: Float64Array) => {
    for (let a = 0; a < 12; a++) {
      const gi = dofMap[a];
      for (let b = 0; b < 12; b++) {
        const gj = dofMap[b];
        if (gj >= gi) {
          const offset = gj - gi;
          if (offset < bw) {
            Kband[gi * bw + offset] += ke[a * 12 + b];
          }
        }
      }
    }
  };

  // Gauss points
  const g2 = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];

  // Assemble element stiffness and distributed concrete bearing pressure load
  const ke = new Float64Array(144);
  const Bb = new Float64Array(36); // 3 x 12
  const Bs = new Float64Array(24); // 2 x 12
  const Nshape = new Float64Array(4);
  const dNdx = new Float64Array(4);
  const dNdy = new Float64Array(4);

  const evalShape = (xi: number, eta: number, hx: number, hy: number) => {
    // Nodes: 0:(0,0), 1:(1,0), 2:(1,1), 3:(0,1)
    Nshape[0] = 0.25 * (1 - xi) * (1 - eta);
    Nshape[1] = 0.25 * (1 + xi) * (1 - eta);
    Nshape[2] = 0.25 * (1 + xi) * (1 + eta);
    Nshape[3] = 0.25 * (1 - xi) * (1 + eta);

    dNdx[0] = (-0.5 * (1 - eta)) / hx;
    dNdx[1] = (0.5 * (1 - eta)) / hx;
    dNdx[2] = (0.5 * (1 + eta)) / hx;
    dNdx[3] = (-0.5 * (1 + eta)) / hx;

    dNdy[0] = (-0.5 * (1 - xi)) / hy;
    dNdy[1] = (-0.5 * (1 + xi)) / hy;
    dNdy[2] = (0.5 * (1 + xi)) / hy;
    dNdy[3] = (0.5 * (1 - xi)) / hy;
  };

  for (let ex = 0; ex < nx; ex++) {
    const x0 = xs[ex];
    const x1 = xs[ex + 1];
    const hx = x1 - x0;
    const xm = 0.5 * (x0 + x1);
    for (let ey = 0; ey < ny; ey++) {
      const y0 = ys[ey];
      const y1 = ys[ey + 1];
      const hy = y1 - y0;
      const ym = 0.5 * (y0 + y1);
      const detJ = 0.25 * hx * hy;

      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);
      const dofMap = [
        n0 * 3, n0 * 3 + 1, n0 * 3 + 2,
        n1 * 3, n1 * 3 + 1, n1 * 3 + 2,
        n2 * 3, n2 * 3 + 1, n2 * 3 + 2,
        n3 * 3, n3 * 3 + 1, n3 * 3 + 2,
      ];

      ke.fill(0);

      // 1. Bending stiffness (2x2 Gauss) & upward bearing pressure load
      for (let gx = 0; gx < 2; gx++) {
        for (let gy = 0; gy < 2; gy++) {
          const xi = g2[gx];
          const eta = g2[gy];
          evalShape(xi, eta, hx, hy);
          Bb.fill(0);
          for (let a = 0; a < 4; a++) {
            const c = a * 3;
            // kxx = d(bx)/dx, kyy = d(by)/dy, kxy = d(bx)/dy + d(by)/dx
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

          // Upward concrete bearing pressure load q(x, y) > 0
          const xGp = xm + 0.5 * hx * xi;
          const yGp = ym + 0.5 * hy * eta;
          const q = bearingC0 + bearingCx * xGp + bearingCy * yGp;
          if (q > 0) {
            for (let a = 0; a < 4; a++) {
              F[dofMap[a * 3]] += Nshape[a] * q * detJ;
            }
          }
        }
      }

      // 2. Shear stiffness (1x1 reduced Gauss at element center, weight = 4)
      evalShape(0, 0, hx, hy);
      Bs.fill(0);
      for (let a = 0; a < 4; a++) {
        const c = a * 3;
        // gamma_xz = dw/dx - bx, gamma_yz = dw/dy - by
        Bs[0 * 12 + c + 0] = dNdx[a];
        Bs[0 * 12 + c + 1] = -Nshape[a];
        Bs[1 * 12 + c + 0] = dNdy[a];
        Bs[1 * 12 + c + 2] = -Nshape[a];
      }
      const wShear = 4 * detJ * Ds;
      for (let i = 0; i < 12; i++) {
        const s0 = Bs[i];
        const s1 = Bs[12 + i];
        for (let j = i; j < 12; j++) {
          const val = (s0 * Bs[j] + s1 * Bs[12 + j]) * wShear;
          ke[i * 12 + j] += val;
          if (j !== i) ke[j * 12 + i] += val;
        }
      }

      addKe(dofMap, ke);
    }
  }

  // 3. Apply downward anchor bolt tension over physical nut/washer bearing patch (-Ti * 1000 N)
  // Distributing over the heavy-hex nut/washer footprint (≈ 1.8·da) avoids logarithmic point-load
  // bending moment singularities on fine meshes (32×32, 64×64) while conserving 100% total force.
  const patchHalfMm = Math.max(0.9 * Math.max(anchorDiaMm, 16), 20);
  const patchSub = 4;
  for (let ai = 0; ai < anchors.length; ai++) {
    const tKN = anchorTensionsKN[ai] ?? 0;
    if (tKN <= 1e-6) continue;
    const ax = Math.max(-halfN, Math.min(halfN, anchors[ai].xMm));
    const ay = Math.max(-halfB, Math.min(halfB, anchors[ai].yMm));
    const px1 = Math.max(-halfN, ax - patchHalfMm);
    const px2 = Math.min(halfN, ax + patchHalfMm);
    const py1 = Math.max(-halfB, ay - patchHalfMm);
    const py2 = Math.min(halfB, ay + patchHalfMm);
    const fSub = (-tKN * 1000) / (patchSub * patchSub);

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
        F[n0 * 3] += 0.25 * (1 - xi) * (1 - eta) * fSub;
        F[n1 * 3] += 0.25 * (1 + xi) * (1 - eta) * fSub;
        F[n2 * 3] += 0.25 * (1 + xi) * (1 + eta) * fSub;
        F[n3 * 3] += 0.25 * (1 - xi) * (1 + eta) * fSub;
      }
    }
  }

  // 4. Identify clamped support nodes along column footprint
  const isNodeClamped = new Uint8Array(nNodes);
  const tol = 2.0;
  for (let ix = 0; ix < nNodesX; ix++) {
    const x = xs[ix];
    for (let iy = 0; iy < nNodesY; iy++) {
      const y = ys[iy];
      let clamped = false;
      if (colCategory === 'BOX') {
        clamped = Math.abs(x) <= halfD + tol && Math.abs(y) <= halfBf + tol;
      } else if (colCategory === 'PIPE') {
        clamped = Math.hypot(x, y) <= halfD + tol;
      } else {
        // RH / BH H-section: clamp along both flanges and the web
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
      if (clamped) isNodeClamped[nodeIndex(ix, iy)] = 1;
    }
  }

  // Apply homogeneous Dirichlet BCs (w = bx = by = 0) at clamped nodes by row/column zeroing
  for (let ni = 0; ni < nNodes; ni++) {
    if (!isNodeClamped[ni]) continue;
    for (let d = 0; d < 3; d++) {
      const dof = ni * 3 + d;
      // Zero column entries above diagonal (i < dof, j = dof)
      const iStart = Math.max(0, dof - bw + 1);
      for (let i = iStart; i < dof; i++) {
        Kband[i * bw + (dof - i)] = 0;
      }
      // Zero row entries right of diagonal (i = dof, j > dof)
      const maxOff = Math.min(bw, nDof - dof);
      for (let off = 1; off < maxOff; off++) {
        Kband[dof * bw + off] = 0;
      }
      Kband[dof * bw] = 1.0;
      F[dof] = 0;
    }
  }

  // 5. Banded Cholesky Factorization: K = L^T L (upper-band storage with active-tail tracking)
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

  // Forward substitution: L^T y = F (using upper-band U = L^T -> U^T y = F)
  const U = new Float64Array(F);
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

  // Backward substitution: U u = y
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

  let maxDeflectionMm = 0;
  for (let ni = 0; ni < nNodes; ni++) {
    const wAbs = Math.abs(U[ni * 3]);
    if (wAbs > maxDeflectionMm) maxDeflectionMm = wAbs;
  }

  // 6. Recover plate bending moments Mxx, Myy, Mxy (kN·m/m) at 2×2 Gauss points of all free elements,
  // then apply mesh-independent physical Design-Strip Averaging (directional yield-line redistribution
  // width b_strip parallel to yield line × weld-toe through-thickness diffusion depth d_toe) to
  // eliminate re-entrant clamped-corner singularities so 16×16 / 32×32 / 64×64 converge consistently.
  const nx2 = nx * 2;
  const ny2 = ny * 2;
  const xs2 = new Float64Array(nx2 + 1);
  const ys2 = new Float64Array(ny2 + 1);
  for (let ex = 0; ex < nx; ex++) {
    xs2[ex * 2] = xs[ex];
    xs2[ex * 2 + 1] = 0.5 * (xs[ex] + xs[ex + 1]);
  }
  xs2[nx2] = xs[nx];
  for (let ey = 0; ey < ny; ey++) {
    ys2[ey * 2] = ys[ey];
    ys2[ey * 2 + 1] = 0.5 * (ys[ey] + ys[ey + 1]);
  }
  ys2[ny2] = ys[ny];

  const nSub = nx2 * ny2;
  const mxxSub = new Float64Array(nSub);
  const myySub = new Float64Array(nSub);
  const mxySub = new Float64Array(nSub);
  const freeSub = new Uint8Array(nSub);

  for (let ex = 0; ex < nx; ex++) {
    const hx = xs[ex + 1] - xs[ex];
    for (let ey = 0; ey < ny; ey++) {
      const hy = ys[ey + 1] - ys[ey];
      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);
      // Skip elements completely inside clamped column interior
      if (isNodeClamped[n0] && isNodeClamped[n1] && isNodeClamped[n2] && isNodeClamped[n3]) {
        continue;
      }

      const bx0 = U[n0 * 3 + 1];
      const by0 = U[n0 * 3 + 2];
      const bx1 = U[n1 * 3 + 1];
      const by1 = U[n1 * 3 + 2];
      const bx2 = U[n2 * 3 + 1];
      const by2 = U[n2 * 3 + 2];
      const bx3 = U[n3 * 3 + 1];
      const by3 = U[n3 * 3 + 2];

      for (let gx = 0; gx < 2; gx++) {
        const xi = g2[gx];
        const sx = ex * 2 + gx;
        for (let gy = 0; gy < 2; gy++) {
          const eta = g2[gy];
          const sy = ey * 2 + gy;
          evalShape(xi, eta, hx, hy);
          const kxx = dNdx[0] * bx0 + dNdx[1] * bx1 + dNdx[2] * bx2 + dNdx[3] * bx3;
          const kyy = dNdy[0] * by0 + dNdy[1] * by1 + dNdy[2] * by2 + dNdy[3] * by3;
          const kxy =
            dNdy[0] * bx0 + dNdx[0] * by0 +
            dNdy[1] * bx1 + dNdx[1] * by1 +
            dNdy[2] * bx2 + dNdx[2] * by2 +
            dNdy[3] * bx3 + dNdx[3] * by3;
          const idx = sx * ny2 + sy;
          mxxSub[idx] = (Db00 * kxx + Db01 * kyy) / 1000;
          myySub[idx] = (Db01 * kxx + Db00 * kyy) / 1000;
          mxySub[idx] = (Db22 * kxy) / 1000;
          freeSub[idx] = 1;
        }
      }
    }
  }

  // Exact 2D continuous summed-area tables on the non-uniform sub-cell grid (O(1) exact rect integral)
  const strideY = ny2 + 1;
  const satSize = (nx2 + 1) * strideY;
  const satArea = new Float64Array(satSize);
  const satMxx = new Float64Array(satSize);
  const satMyy = new Float64Array(satSize);
  const satMxy = new Float64Array(satSize);

  for (let sx = 0; sx < nx2; sx++) {
    const dx = xs2[sx + 1] - xs2[sx];
    const rowCur = (sx + 1) * strideY;
    const rowPrev = sx * strideY;
    let accA = 0;
    let accX = 0;
    let accY = 0;
    let accXY = 0;
    for (let sy = 0; sy < ny2; sy++) {
      const idx = sx * ny2 + sy;
      if (freeSub[idx]) {
        const dA = dx * (ys2[sy + 1] - ys2[sy]);
        accA += dA;
        accX += mxxSub[idx] * dA;
        accY += myySub[idx] * dA;
        accXY += mxySub[idx] * dA;
      }
      satArea[rowCur + sy + 1] = satArea[rowPrev + sy + 1] + accA;
      satMxx[rowCur + sy + 1] = satMxx[rowPrev + sy + 1] + accX;
      satMyy[rowCur + sy + 1] = satMyy[rowPrev + sy + 1] + accY;
      satMxy[rowCur + sy + 1] = satMxy[rowPrev + sy + 1] + accXY;
    }
  }

  const findSubCell = (arr: Float64Array, n: number, v: number): number => {
    if (v <= arr[0]) return 0;
    if (v >= arr[n]) return n - 1;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (v >= arr[mid + 1]) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  const evalSatAt = (sat: Float64Array, x: number, y: number): number => {
    const ix = findSubCell(xs2, nx2, x);
    const iy = findSubCell(ys2, ny2, y);
    const tx = Math.max(0, Math.min(1, (x - xs2[ix]) / Math.max(xs2[ix + 1] - xs2[ix], 1e-9)));
    const ty = Math.max(0, Math.min(1, (y - ys2[iy]) / Math.max(ys2[iy + 1] - ys2[iy], 1e-9)));
    const r0 = ix * strideY;
    const r1 = (ix + 1) * strideY;
    const v00 = sat[r0 + iy];
    const v10 = sat[r1 + iy];
    const v01 = sat[r0 + iy + 1];
    const v11 = sat[r1 + iy + 1];
    return (1 - tx) * (1 - ty) * v00 + tx * (1 - ty) * v10 + (1 - tx) * ty * v01 + tx * ty * v11;
  };

  const rectIntegral = (sat: Float64Array, xA: number, xB: number, yA: number, yB: number): number =>
    evalSatAt(sat, xB, yB) - evalSatAt(sat, xA, yB) - evalSatAt(sat, xB, yA) + evalSatAt(sat, xA, yA);

  // Mesh-independent physical design-strip dimensions (mm):
  // - bStrip: transverse plastic yield-line redistribution width (parallel to bending line)
  // - dToe: longitudinal weld-toe / through-thickness 45° diffusion depth (perpendicular to bending line)
  const minPlateDim = Math.min(N, B);
  const bStrip = Math.min(Math.max(2.5 * t, 100), 0.3 * minPlateDim, 220);
  const dToe = Math.min(Math.max(0.6 * t, 20), 45);
  const minFreeFrac = 0.45;

  const clampWindow = (center: number, width: number, halfSpan: number): [number, number] => {
    const w = Math.min(width, 2 * halfSpan);
    let a = center - 0.5 * w;
    let b = center + 0.5 * w;
    if (a < -halfSpan) {
      a = -halfSpan;
      b = a + w;
    } else if (b > halfSpan) {
      b = halfSpan;
      a = b - w;
    }
    return [a, b];
  };

  let mxxMax = 0;
  let myyMax = 0;
  let mxyMax = 0;
  let mPrincMax = 0;
  let mCompMax = 0;
  let mTensMax = 0;

  // Evaluate smoothed strip moments over a mesh-independent physical scan grid (48×48)
  // plus every free sub-cell center so peak detection is identical across 16×16 / 32×32 / 64×64.
  const scanN = 48;
  const evalPoint = (cx: number, cy: number) => {
    const ix = findSubCell(xs2, nx2, cx);
    const iy = findSubCell(ys2, ny2, cy);
    if (!freeSub[ix * ny2 + iy]) return;

    // 1) Mxx strip: narrow along X (dToe), wide along Y (bStrip)
    const [xA1, xB1] = clampWindow(cx, dToe, halfN);
    const [yA1, yB1] = clampWindow(cy, bStrip, halfB);
    const area1 = rectIntegral(satArea, xA1, xB1, yA1, yB1);
    const nomArea1 = (xB1 - xA1) * (yB1 - yA1);
    let mxxVal = 0;
    let hasMxx = false;
    if (area1 >= minFreeFrac * nomArea1 && area1 > 1e-6) {
      mxxVal = rectIntegral(satMxx, xA1, xB1, yA1, yB1) / area1;
      hasMxx = true;
    }

    // 2) Myy strip: wide along X (bStrip), narrow along Y (dToe)
    const [xA2, xB2] = clampWindow(cx, bStrip, halfN);
    const [yA2, yB2] = clampWindow(cy, dToe, halfB);
    const area2 = rectIntegral(satArea, xA2, xB2, yA2, yB2);
    const nomArea2 = (xB2 - xA2) * (yB2 - yA2);
    let myyVal = 0;
    let hasMyy = false;
    if (area2 >= minFreeFrac * nomArea2 && area2 > 1e-6) {
      myyVal = rectIntegral(satMyy, xA2, xB2, yA2, yB2) / area2;
      hasMyy = true;
    }

    // 3) Mxy patch: symmetric square (0.75 * bStrip)
    const patchW = 0.75 * bStrip;
    const [xA3, xB3] = clampWindow(cx, patchW, halfN);
    const [yA3, yB3] = clampWindow(cy, patchW, halfB);
    const area3 = rectIntegral(satArea, xA3, xB3, yA3, yB3);
    const nomArea3 = (xB3 - xA3) * (yB3 - yA3);
    let mxyVal = 0;
    if (area3 >= minFreeFrac * nomArea3 && area3 > 1e-6) {
      mxyVal = rectIntegral(satMxy, xA3, xB3, yA3, yB3) / area3;
    }

    const absMxx = hasMxx ? Math.abs(mxxVal) : 0;
    const absMyy = hasMyy ? Math.abs(myyVal) : 0;
    const absMxy = Math.abs(mxyVal);

    if (absMxx > mxxMax) mxxMax = absMxx;
    if (absMyy > myyMax) myyMax = absMyy;
    if (absMxy > mxyMax) mxyMax = absMxy;

    if (hasMxx || hasMyy) {
      const avg = 0.5 * (mxxVal + myyVal);
      const rad = Math.hypot(0.5 * (mxxVal - myyVal), mxyVal);
      const mP = Math.max(Math.abs(avg + rad), Math.abs(avg - rad));
      if (mP > mPrincMax) mPrincMax = mP;

      const sCenter = bearingC0 + bearingCx * cx + bearingCy * cy;
      const mLocal = Math.max(absMxx, absMyy);
      if (sCenter >= 0) {
        if (mLocal > mCompMax) mCompMax = mLocal;
      } else {
        if (mLocal > mTensMax) mTensMax = mLocal;
      }
    }
  };

  for (let i = 0; i < scanN; i++) {
    const cx = -halfN + ((i + 0.5) / scanN) * N;
    for (let j = 0; j < scanN; j++) {
      const cy = -halfB + ((j + 0.5) / scanN) * B;
      evalPoint(cx, cy);
    }
  }
  // Also sample directly along the 4 column-face strip centerlines (x = ±(halfD + dToe/2), y = ±(halfBf + dToe/2))
  const faceXs = [-(halfD + 0.5 * dToe), halfD + 0.5 * dToe].filter(
    (x) => x > -halfN && x < halfN
  );
  const faceYs = [-(halfBf + 0.5 * dToe), halfBf + 0.5 * dToe].filter(
    (y) => y > -halfB && y < halfB
  );
  for (const fx of faceXs) {
    for (let j = 0; j < scanN; j++) {
      evalPoint(fx, -halfB + ((j + 0.5) / scanN) * B);
    }
  }
  for (const fy of faceYs) {
    for (let i = 0; i < scanN; i++) {
      evalPoint(-halfN + ((i + 0.5) / scanN) * N, fy);
    }
  }

  return {
    mxxMaxKNmPerM: mxxMax,
    myyMaxKNmPerM: myyMax,
    mxyMaxKNmPerM: mxyMax,
    mPrincipalMaxKNmPerM: mPrincMax,
    mDesignKNmPerM: Math.max(mxxMax, myyMax),
    mCompMaxKNmPerM: mCompMax,
    mTensMaxKNmPerM: mTensMax,
    maxDeflectionMm,
    meshNx: nx,
    meshNy: ny,
  };
}
