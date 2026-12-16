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

/** Build sorted non-uniform 1D grid coordinates including key structural lines */
function buildAxisGrid(halfSpan: number, keyPoints: number[], minSubdiv = 3): number[] {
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

  const coords: number[] = [dedup[0]];
  const totalSpan = 2 * halfSpan;
  for (let i = 0; i < dedup.length - 1; i++) {
    const a = dedup[i];
    const b = dedup[i + 1];
    const segLen = b - a;
    const nSub = Math.max(
      i === 0 || i === dedup.length - 2 ? minSubdiv : 2,
      Math.min(5, Math.round((segLen / totalSpan) * 14))
    );
    for (let k = 1; k <= nSub; k++) {
      coords.push(a + (segLen * k) / nSub);
    }
  }
  return coords;
}

/**
 * 2D Mindlin-Reissner Q4 Plate FEM Solver (Selective Reduced Integration: 2×2 bending, 1×1 shear)
 * Matches midas Design+ base plate 2D plate FEM thickness analysis:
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
  const xs = buildAxisGrid(halfN, [-halfD, 0, halfD], 3);
  const ys = buildAxisGrid(halfB, [-halfBf, 0, halfBf], 3);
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

  // 3. Apply downward anchor bolt tension point loads (-Ti * 1000 N)
  for (let ai = 0; ai < anchors.length; ai++) {
    const tKN = anchorTensionsKN[ai] ?? 0;
    if (tKN <= 1e-6) continue;
    const ax = Math.max(-halfN, Math.min(halfN, anchors[ai].xMm));
    const ay = Math.max(-halfB, Math.min(halfB, anchors[ai].yMm));
    let ex = 0;
    for (let i = 0; i < nx - 1; i++) {
      if (ax >= xs[i + 1]) ex = i + 1;
    }
    let ey = 0;
    for (let j = 0; j < ny - 1; j++) {
      if (ay >= ys[j + 1]) ey = j + 1;
    }
    const hx = xs[ex + 1] - xs[ex];
    const hy = ys[ey + 1] - ys[ey];
    const xi = ((ax - xs[ex]) / Math.max(hx, 1e-6)) * 2 - 1;
    const eta = ((ay - ys[ey]) / Math.max(hy, 1e-6)) * 2 - 1;
    evalShape(xi, eta, hx, hy);

    const n0 = nodeIndex(ex, ey);
    const n1 = nodeIndex(ex + 1, ey);
    const n2 = nodeIndex(ex + 1, ey + 1);
    const n3 = nodeIndex(ex, ey + 1);
    const fDown = -tKN * 1000;
    F[n0 * 3] += Nshape[0] * fDown;
    F[n1 * 3] += Nshape[1] * fDown;
    F[n2 * 3] += Nshape[2] * fDown;
    F[n3 * 3] += Nshape[3] * fDown;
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

  // 5. Banded Cholesky Factorization: K = L^T L (upper-band storage)
  for (let i = 0; i < nDof; i++) {
    let diag = Kband[i * bw];
    if (diag <= 1e-12) diag = 1e-12;
    const root = Math.sqrt(diag);
    Kband[i * bw] = root;
    const invRoot = 1 / root;
    const maxOff = Math.min(bw, nDof - i);
    for (let off = 1; off < maxOff; off++) {
      Kband[i * bw + off] *= invRoot;
    }
    for (let off = 1; off < maxOff; off++) {
      const uik = Kband[i * bw + off];
      if (uik === 0) continue;
      const rowK = i + off;
      const maxOffK = Math.min(bw, nDof - rowK);
      const limit = Math.min(maxOff - off, maxOffK);
      for (let m = 0; m < limit; m++) {
        Kband[rowK * bw + m] -= uik * Kband[i * bw + off + m];
      }
    }
  }

  // Forward substitution: L^T y = F (using upper-band U = L^T -> U^T y = F)
  const U = new Float64Array(F);
  for (let i = 0; i < nDof; i++) {
    const yi = U[i] / Kband[i * bw];
    U[i] = yi;
    if (yi === 0) continue;
    const maxOff = Math.min(bw, nDof - i);
    for (let off = 1; off < maxOff; off++) {
      U[i + off] -= Kband[i * bw + off] * yi;
    }
  }

  // Backward substitution: U u = y
  for (let i = nDof - 1; i >= 0; i--) {
    let sum = U[i];
    const maxOff = Math.min(bw, nDof - i);
    for (let off = 1; off < maxOff; off++) {
      sum -= Kband[i * bw + off] * U[i + off];
    }
    U[i] = sum / Kband[i * bw];
  }

  let maxDeflectionMm = 0;
  for (let ni = 0; ni < nNodes; ni++) {
    const wAbs = Math.abs(U[ni * 3]);
    if (wAbs > maxDeflectionMm) maxDeflectionMm = wAbs;
  }

  // 6. Recover plate bending moments Mxx, Myy, Mxy (N·mm/mm = kN·m/m) at 2×2 Gauss points of all free elements
  let mxxMax = 0;
  let myyMax = 0;
  let mxyMax = 0;
  let mPrincMax = 0;
  let mCompMax = 0;
  let mTensMax = 0;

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

      const n0 = nodeIndex(ex, ey);
      const n1 = nodeIndex(ex + 1, ey);
      const n2 = nodeIndex(ex + 1, ey + 1);
      const n3 = nodeIndex(ex, ey + 1);
      // Skip elements completely inside clamped column interior
      if (isNodeClamped[n0] && isNodeClamped[n1] && isNodeClamped[n2] && isNodeClamped[n3]) {
        continue;
      }

      // Evaluate centroidal plate moments at element center (xi=0, eta=0),
      // matching midas Design+ Plate Center output (avoids unphysical corner-node singularities)
      evalShape(0, 0, hx, hy);
      const nodes = [n0, n1, n2, n3];
      let kxx = 0;
      let kyy = 0;
      let kxy = 0;
      for (let a = 0; a < 4; a++) {
        const bx = U[nodes[a] * 3 + 1];
        const by = U[nodes[a] * 3 + 2];
        kxx += dNdx[a] * bx;
        kyy += dNdy[a] * by;
        kxy += dNdy[a] * bx + dNdx[a] * by;
      }
      // 1 kN·m/m = 1000 N·mm/mm => divide N·mm/mm by 1000 to get kN·m/m
      const mxx = (Db00 * kxx + Db01 * kyy) / 1000;
      const myy = (Db01 * kxx + Db00 * kyy) / 1000;
      const mxy = (Db22 * kxy) / 1000;

      const absMxx = Math.abs(mxx);
      const absMyy = Math.abs(myy);
      const absMxy = Math.abs(mxy);
      const avg = 0.5 * (mxx + myy);
      const rad = Math.hypot(0.5 * (mxx - myy), mxy);
      const mP = Math.max(Math.abs(avg + rad), Math.abs(avg - rad));

      if (absMxx > mxxMax) mxxMax = absMxx;
      if (absMyy > myyMax) myyMax = absMyy;
      if (absMxy > mxyMax) mxyMax = absMxy;
      if (mP > mPrincMax) mPrincMax = mP;

      const sCenter = bearingC0 + bearingCx * xm + bearingCy * ym;
      const mLocal = Math.max(absMxx, absMyy);
      if (sCenter >= 0) {
        if (mLocal > mCompMax) mCompMax = mLocal;
      } else {
        if (mLocal > mTensMax) mTensMax = mLocal;
      }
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
