import { computeSectionProperties, getSteelSectionItem } from '../data/steelCatalog';
import { analyzeSteelBasePlate } from './steelDesignEngine';
import type {
  BasePlateAnchorLayoutMode,
  SteelBasePlateInput,
  SteelBasePlateResult,
  SteelDesignMethod,
  SteelUnitSystem,
} from '../types/steel';

export const STD_PLATE_THICKNESSES_MM = [
  16, 19, 22, 25, 28, 32, 36, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 110, 120,
] as const;

export const STD_ANCHOR_DIAS_MM = [20, 22, 24, 27, 30, 33, 36, 42, 48, 56, 64] as const;

export interface BasePlateAutoDesignOptions {
  /** Target maximum governing D/C ratio (e.g. 0.85, 0.90, 0.95, 1.00) */
  targetMaxRatio: number;
  /** Keep current pedestal N2 × B2 × ha unchanged */
  lockPedestalSize: boolean;
  /** Keep current anchor bolt diameter unchanged */
  lockAnchorDia: boolean;
  /** Allow switching to shear lug if anchors alone cannot satisfy shear / interaction */
  allowShearLug: boolean;
}

export interface BasePlateAutoDesignCandidate {
  id: string;
  label: string;
  badge: string;
  input: SteelBasePlateInput;
  result: SteelBasePlateResult;
  plateWeightKg: number;
  anchorWeightKg: number;
  totalSteelWeightKg: number;
  score: number;
  summaryNotes: string[];
}

export interface BasePlateAutoDesignOutput {
  success: boolean;
  best: BasePlateAutoDesignCandidate | null;
  alternatives: BasePlateAutoDesignCandidate[];
  evaluatedCount: number;
  elapsedMs: number;
  diagnostics: string[];
}

interface LayoutPattern {
  mode: BasePlateAnchorLayoutMode;
  colsX: number;
  rowsY: number;
  totalCount: number;
}

const LAYOUT_PATTERNS_UNIAXIAL: LayoutPattern[] = [
  { mode: 'two-side', colsX: 2, rowsY: 2, totalCount: 4 },
  { mode: 'two-side', colsX: 2, rowsY: 3, totalCount: 6 },
  { mode: 'two-side', colsX: 2, rowsY: 4, totalCount: 8 },
  { mode: 'perimeter', colsX: 4, rowsY: 4, totalCount: 12 },
];

const LAYOUT_PATTERNS_BIAXIAL: LayoutPattern[] = [
  { mode: 'perimeter', colsX: 3, rowsY: 3, totalCount: 8 },
  { mode: 'perimeter', colsX: 4, rowsY: 4, totalCount: 12 },
  { mode: 'perimeter', colsX: 5, rowsY: 5, totalCount: 16 },
  { mode: 'two-side', colsX: 2, rowsY: 3, totalCount: 6 },
];

function roundUpToStep(val: number, step: number): number {
  return Math.ceil(val / step) * step;
}

function pickStdPlateThickness(reqMm: number): number {
  for (const t of STD_PLATE_THICKNESSES_MM) {
    if (t >= reqMm - 1e-6) return t;
  }
  return STD_PLATE_THICKNESSES_MM[STD_PLATE_THICKNESSES_MM.length - 1];
}

function nextStdPlateThickness(curMm: number): number {
  for (const t of STD_PLATE_THICKNESSES_MM) {
    if (t > curMm + 1e-6) return t;
  }
  return curMm;
}

function computeWeights(input: SteelBasePlateInput, totalAnchors: number) {
  const plateWeightKg = input.plateNMm * input.plateBMm * input.plateThicknessMm * 7.85e-6;
  const anchorAreaMm2 = (Math.PI * input.anchorDiaMm * input.anchorDiaMm) / 4;
  const anchorLenMm = input.anchorEmbedmentMm + input.plateThicknessMm + (input.groutThicknessMm ?? 0) + 120;
  const anchorWeightKg = totalAnchors * anchorAreaMm2 * anchorLenMm * 7.85e-6;
  const lugWeightKg =
    input.shearTransferMode === 'shear_lug'
      ? (input.shearLugWidthMm ?? 300) * (input.shearLugDepthMm ?? 150) * 32 * 7.85e-6
      : 0;
  const totalSteelWeightKg = plateWeightKg + anchorWeightKg + lugWeightKg;
  // Economic proxy: steel mass + modest drilling/fabrication penalty per anchor & shear lug
  const score =
    totalSteelWeightKg +
    totalAnchors * 3.5 +
    (input.shearTransferMode === 'shear_lug' ? 35 : 0);
  return { plateWeightKg, anchorWeightKg, totalSteelWeightKg, score };
}

function isResultPassing(res: SteelBasePlateResult, targetMaxRatio: number): boolean {
  const effBearRatio =
    res.femSupportMode === 'winkler' && res.femWinklerBearingRatio > 0
      ? Math.max(res.bearingRatio, res.femWinklerBearingRatio)
      : res.bearingRatio;
  const effGov = Math.max(res.governingRatio, effBearRatio);
  return res.overallPass && effGov <= targetMaxRatio + 1e-6;
}

function getEffectiveGovRatio(res: SteelBasePlateResult): number {
  const effBearRatio =
    res.femSupportMode === 'winkler' && res.femWinklerBearingRatio > 0
      ? Math.max(res.bearingRatio, res.femWinklerBearingRatio)
      : res.bearingRatio;
  return Math.max(res.governingRatio, effBearRatio);
}

function buildSummaryNotes(
  base: SteelBasePlateInput,
  cand: SteelBasePlateInput,
  res: SteelBasePlateResult
): string[] {
  const notes: string[] = [];
  if (cand.plateNMm !== base.plateNMm || cand.plateBMm !== base.plateBMm) {
    notes.push(`底板平面 ${base.plateNMm}×${base.plateBMm} → ${cand.plateNMm}×${cand.plateBMm} mm`);
  }
  if (cand.plateThicknessMm !== base.plateThicknessMm) {
    notes.push(`板厚 tp ${base.plateThicknessMm} → ${cand.plateThicknessMm} mm`);
  }
  if (
    cand.anchorDiaMm !== base.anchorDiaMm ||
    res.totalAnchorCount !== base.anchorTotalCount ||
    cand.anchorLayoutMode !== base.anchorLayoutMode
  ) {
    notes.push(
      `錨栓 ${res.totalAnchorCount}-M${cand.anchorDiaMm}（${cand.anchorLayoutMode === 'perimeter' ? '四周環佈' : '兩側對稱'}）`
    );
  }
  if (cand.anchorEmbedmentMm !== base.anchorEmbedmentMm) {
    notes.push(`埋深 hef ${base.anchorEmbedmentMm} → ${cand.anchorEmbedmentMm} mm`);
  }
  if (
    cand.pedestalNMm !== base.pedestalNMm ||
    cand.pedestalBMm !== base.pedestalBMm ||
    (cand.pedestalHeightMm ?? 800) !== (base.pedestalHeightMm ?? 800)
  ) {
    notes.push(
      `基座 ${cand.pedestalNMm}×${cand.pedestalBMm}×${cand.pedestalHeightMm ?? res.concreteCh17.pedestalHeightMm} mm`
    );
  }
  if (cand.shearTransferMode === 'shear_lug' && base.shearTransferMode !== 'shear_lug') {
    notes.push(`自動啟用剪力榫 (${cand.shearLugWidthMm ?? 300}×${cand.shearLugDepthMm ?? 150} mm)`);
  } else if (
    cand.shearTransferMode === 'anchor_friction' &&
    base.shearTransferMode !== 'anchor_friction'
  ) {
    notes.push('剪力模式調整為底板摩擦＋錨栓共同抗剪 (§10.10.2)');
  }
  if (notes.length === 0) {
    notes.push('現行配置已滿足設計目標');
  }
  return notes;
}

/**
 * 自動設計柱底板與基礎錨栓（以 midas Design+ 2D Plate FEM ＋ 112 年混凝土規範第 17 章為核心）
 * - 第一階段：以 16×16 網格快速篩選 (N×B, 錨栓直徑/排列, hef, 標準板厚 tp, 剪力榫) 候選方案
 * - 第二階段：以使用者設定之精細 FEM 網格與支承模式複驗前段最經濟方案，輸出最多 3 組推薦方案
 */
export function autoDesignSteelBasePlate(
  baseInput: SteelBasePlateInput,
  method: SteelDesignMethod,
  unit: SteelUnitSystem,
  options: BasePlateAutoDesignOptions
): BasePlateAutoDesignOutput {
  const t0 = performance.now();
  const target = Math.min(Math.max(options.targetMaxRatio, 0.7), 1.0);

  const colItem = getSteelSectionItem(baseInput.columnSectionId);
  const colSec = computeSectionProperties(colItem);
  const isRotY = (baseInput.columnOrientation ?? 'X') === 'Y';
  const dAlongN = isRotY ? colSec.bfMm : colSec.dMm;
  const bAlongB = isRotY ? colSec.dMm : colSec.bfMm;

  const hasMux = Math.abs(baseInput.muKNm) > 1e-2;
  const hasMuy = Math.abs(baseInput.muyKNm ?? 0) > 1e-2;
  const isBiaxial = hasMux && hasMuy;
  const hasShear = Math.hypot(baseInput.vuKN, baseInput.vuyKN ?? 0) > 1e-2;
  const groutMm =
    baseInput.groutThicknessMm !== undefined
      ? Math.max(0, baseInput.groutThicknessMm)
      : (baseInput.contactSurfaceType ?? 'grout_above') === 'grout_above'
        ? 50
        : 0;

  const basePedN = Math.max(baseInput.pedestalNMm, dAlongN + 200);
  const basePedB = Math.max(baseInput.pedestalBMm, bAlongB + 200);
  const basePedH = Math.max(baseInput.pedestalHeightMm ?? 800, 350);

  // Candidate anchor diameters (compact standard set for fast <350ms search)
  const diaList: number[] = options.lockAnchorDia
    ? [baseInput.anchorDiaMm]
    : Array.from(new Set([24, 30, 36, 42, 48, baseInput.anchorDiaMm]))
        .filter((d) => d >= 20 && d <= 64)
        .sort((a, b) => a - b);

  // Candidate plate sizes (N, B) in 50 mm increments around column footprint (max 4 sizes)
  const minOverhangBase = Math.max(120, Math.min(200, Math.round(dAlongN * 0.25)));
  const minPlateN = roundUpToStep(dAlongN + 2 * minOverhangBase, 50);
  const minPlateB = roundUpToStep(bAlongB + 2 * minOverhangBase, 50);
  const maxPlateN = options.lockPedestalSize ? basePedN : Math.max(basePedN, minPlateN + 450);
  const maxPlateB = options.lockPedestalSize ? basePedB : Math.max(basePedB, minPlateB + 450);

  const plateSizeMap = new Map<string, { N: number; B: number }>();
  const addPlateSize = (nVal: number, bVal: number) => {
    const N = Math.min(Math.max(roundUpToStep(nVal, 50), dAlongN + 120), maxPlateN);
    const B = Math.min(Math.max(roundUpToStep(bVal, 50), bAlongB + 120), maxPlateB);
    plateSizeMap.set(`${N}x${B}`, { N, B });
  };
  addPlateSize(baseInput.plateNMm, baseInput.plateBMm);
  for (const extra of [0, 150, 300]) {
    addPlateSize(minPlateN + extra, minPlateB + extra);
  }
  const plateSizes = Array.from(plateSizeMap.values())
    .sort((a, b) => a.N * a.B - b.N * b.B)
    .slice(0, 4);

  const patterns = isBiaxial ? LAYOUT_PATTERNS_BIAXIAL : LAYOUT_PATTERNS_UNIAXIAL;
  let evaluatedCount = 0;

  interface ScreenedCandidate {
    input: SteelBasePlateInput;
    fastResult: SteelBasePlateResult;
    score: number;
    passes: boolean;
    effGov: number;
  }

  const passingPool: ScreenedCandidate[] = [];
  let bestEffort: ScreenedCandidate | null = null;

  const evalFast = (candInput: SteelBasePlateInput): SteelBasePlateResult => {
    evaluatedCount += 1;
    return analyzeSteelBasePlate(
      {
        ...candInput,
        femMeshSize: 16,
        femMeshType: 'structured',
        femSupportMode: 'rigid_contact',
      },
      method,
      unit
    );
  };

  // Phase 1: Fast screening across plate sizes, anchor layouts, diameters & embedments
  const vuTotalKN = Math.hypot(baseInput.vuKN, baseInput.vuyKN ?? 0);
  for (const { N, B } of plateSizes) {
    if (passingPool.length >= 8 && N * B > plateSizes[0].N * plateSizes[0].B * 1.8) {
      break;
    }

    for (const pat of patterns) {
      const maxSlotsAlongX = Math.max(2, Math.floor((N - 100) / 110) + 1);
      const maxSlotsAlongY = Math.max(2, Math.floor((B - 100) / 110) + 1);
      if (pat.colsX > maxSlotsAlongX || pat.rowsY > maxSlotsAlongY) continue;

      for (const da of diaList) {
        const edgePlate = Math.min(
          Math.max(roundUpToStep(Math.max(2.2 * da, 65), 5), 60),
          Math.floor(Math.min((N - dAlongN) / 2, (B - bAlongB) / 2) - 10)
        );
        if (edgePlate < 45) continue;

        let pedN = basePedN;
        let pedB = basePedB;
        let pedH = basePedH;

        const hefOptions = Array.from(
          new Set([
            roundUpToStep(Math.max(14 * da, 400), 50),
            roundUpToStep(Math.max(20 * da, 700), 50),
          ])
        ).filter((h) => (options.lockPedestalSize ? h <= basePedH - 80 : h <= 1300));

        if (hefOptions.length === 0) {
          hefOptions.push(Math.max(150, basePedH - 100));
        }

        for (const hef of hefOptions) {
          if (!options.lockPedestalSize) {
            const minEdgeMargin = Math.max(250, Math.min(Math.round(hef * 0.7), 500));
            pedN = Math.max(basePedN, roundUpToStep(N + 2 * minEdgeMargin, 100));
            pedB = Math.max(basePedB, roundUpToStep(B + 2 * minEdgeMargin, 100));
            pedH = Math.max(basePedH, roundUpToStep(hef + 200, 100));
          } else {
            pedN = Math.max(basePedN, N);
            pedB = Math.max(basePedB, B);
            pedH = basePedH;
          }

          const makeCandInput = (
            tpMm: number,
            shearMode: SteelBasePlateInput['shearTransferMode'],
            lugW?: number,
            lugD?: number
          ): SteelBasePlateInput => ({
            ...baseInput,
            plateNMm: N,
            plateBMm: B,
            plateThicknessMm: tpMm,
            pedestalNMm: pedN,
            pedestalBMm: pedB,
            pedestalHeightMm: pedH,
            groutNMm: groutMm > 0 ? Math.min(N + 2 * groutMm, pedN) : undefined,
            groutBMm: groutMm > 0 ? Math.min(B + 2 * groutMm, pedB) : undefined,
            anchorLayoutMode: pat.mode,
            anchorColsX: pat.colsX,
            anchorRowsY: pat.rowsY,
            anchorTotalCount: pat.totalCount,
            anchorDiaMm: da,
            anchorEmbedmentMm: hef,
            anchorEdgeDistMm: edgePlate,
            anchorEdgeXMm: edgePlate,
            anchorEdgeYMm: edgePlate,
            customAnchors: undefined,
            shearTransferMode: shearMode,
            ...(shearMode === 'shear_lug'
              ? {
                  shearLugWidthMm: lugW ?? Math.min(Math.max(Math.round(bAlongB * 0.75), 250), Math.round(B * 0.65)),
                  shearLugDepthMm: lugD ?? roundUpToStep(Math.max(groutMm + 140, Math.min(350, groutMm + vuTotalKN / 2.2)), 20),
                }
              : {}),
          });

          // Single fast FEM probe — in linear plate bending M_FEM is independent of tp,
          // so we size standard tp directly from res.tpReqMm / target!
          const initMode = baseInput.shearTransferMode ?? 'anchor_only';
          let res = evalFast(makeCandInput(Math.max(baseInput.plateThicknessMm, 40), initMode));
          let sizedTp = pickStdPlateThickness(res.tpReqMm / target);
          let candInput = makeCandInput(sizedTp, initMode);

          // Estimate non-plate governing ratio directly (plate thickness is sized to <= target)
          const nonPlateGov = (r: SteelBasePlateResult) =>
            Math.max(
              r.bearingRatio,
              r.anchorTensRatio,
              r.shearRatio,
              r.anchorInteractionRatio,
              r.concreteCh17.governingRatio
            );

          let estGov = Math.max(nonPlateGov(res), res.tpReqMm / sizedTp);
          let estPass = estGov <= target + 1e-6 && res.sideFaceBlowoutOk && res.concreteCh17.overallPass;

          // If shear / Ch.17 shear blocks passing and auto shear mode is allowed, try anchor_friction (§10.10.2) & shear_lug (§17.11)
          if (
            !estPass &&
            options.allowShearLug &&
            hasShear &&
            (res.shearRatio > target ||
              res.concreteCh17.governingShearRatio > target ||
              res.concreteCh17.interactionRatio > target)
          ) {
            // Option A: Base plate friction + anchors (§10.10.2 式 10.10-1) when in compression
            if (initMode === 'anchor_only' && baseInput.puKN > 50) {
              const fricRes = evalFast(makeCandInput(sizedTp, 'anchor_friction'));
              const fricTp = pickStdPlateThickness(fricRes.tpReqMm / target);
              const fricEstGov = Math.max(nonPlateGov(fricRes), fricRes.tpReqMm / fricTp);
              if (fricEstGov < estGov) {
                candInput = makeCandInput(fricTp, 'anchor_friction');
                res = fricRes;
                estGov = fricEstGov;
                estPass =
                  estGov <= target + 1e-6 &&
                  fricRes.sideFaceBlowoutOk &&
                  fricRes.concreteCh17.overallPass;
              }
            }

            // Option B: Shear lug (§17.11) if still not passing
            if (!estPass && initMode !== 'shear_lug') {
              const lugW = Math.min(Math.max(roundUpToStep(Math.max(bAlongB * 0.85, vuTotalKN * 1.1), 50), 300), Math.round(B * 0.75));
              const reqHefSl = Math.max(150, Math.min(pedH - groutMm - 200, roundUpToStep((vuTotalKN * 1000) / Math.max(0.65 * 0.85 * baseInput.concreteFcMpa * lugW * target, 1), 20)));
              const lugD = Math.min(roundUpToStep(groutMm + Math.max(reqHefSl, 180), 20), Math.max(pedH - 180, 200));
              const lugRes = evalFast(makeCandInput(sizedTp, 'shear_lug', lugW, lugD));
              const lugTp = pickStdPlateThickness(lugRes.tpReqMm / target);
              const lugEstGov = Math.max(nonPlateGov(lugRes), lugRes.tpReqMm / lugTp);
              if (lugEstGov < estGov) {
                candInput = makeCandInput(lugTp, 'shear_lug', lugW, lugD);
                res = lugRes;
                estGov = lugEstGov;
                estPass =
                  estGov <= target + 1e-6 &&
                  lugRes.sideFaceBlowoutOk &&
                  lugRes.concreteCh17.overallPass;
              }
            }
          }

          const { score } = computeWeights(candInput, res.totalAnchorCount);
          const item: ScreenedCandidate = {
            input: candInput,
            fastResult: res,
            score,
            passes: estPass,
            effGov: estGov,
          };

          if (!bestEffort || estGov < bestEffort.effGov) {
            bestEffort = item;
          }
          if (estPass) {
            passingPool.push(item);
            break;
          }
        }
      }
    }
  }

  // Phase 2: Full-precision verification using the user's exact FEM mesh & contact model
  const verifyCandidate = (
    cand: ScreenedCandidate,
    label: string,
    badge: string,
    id: string
  ): BasePlateAutoDesignCandidate => {
    let finalInput: SteelBasePlateInput = {
      ...cand.input,
      femMeshSize: baseInput.femMeshSize,
      femMeshType: baseInput.femMeshType,
      femSupportMode: baseInput.femSupportMode,
      femWinklerKsKgfCm3: baseInput.femWinklerKsKgfCm3,
    };
    evaluatedCount += 1;
    let finalRes = analyzeSteelBasePlate(finalInput, method, unit);

    // If finer mesh or Winkler slightly raises tpReqMm, step up tp up to 2 standard sizes
    for (let bump = 0; bump < 2; bump++) {
      if (finalRes.plateThicknessRatio > target) {
        const nextTp = Math.max(
          pickStdPlateThickness(finalRes.tpReqMm / target),
          nextStdPlateThickness(finalInput.plateThicknessMm)
        );
        if (nextTp > finalInput.plateThicknessMm) {
          finalInput = { ...finalInput, plateThicknessMm: nextTp };
          evaluatedCount += 1;
          finalRes = analyzeSteelBasePlate(finalInput, method, unit);
        } else {
          break;
        }
      } else {
        break;
      }
    }

    const w = computeWeights(finalInput, finalRes.totalAnchorCount);
    return {
      id,
      label,
      badge,
      input: finalInput,
      result: finalRes,
      plateWeightKg: w.plateWeightKg,
      anchorWeightKg: w.anchorWeightKg,
      totalSteelWeightKg: w.totalSteelWeightKg,
      score: w.score,
      summaryNotes: buildSummaryNotes(baseInput, finalInput, finalRes),
    };
  };

  const verifiedPass: BasePlateAutoDesignCandidate[] = [];
  if (passingPool.length > 0) {
    passingPool.sort((a, b) => a.score - b.score);

    // Pick diverse top finalists before full-precision verification
    const finalists: Array<{ cand: ScreenedCandidate; label: string; badge: string; id: string }> = [];
    const seenKeys = new Set<string>();
    const makeKey = (c: ScreenedCandidate) =>
      `${c.input.plateNMm}x${c.input.plateBMm}x${c.input.plateThicknessMm}-${c.input.anchorTotalCount}M${c.input.anchorDiaMm}-${c.input.shearTransferMode}`;

    // 1. Most economical overall
    finalists.push({ cand: passingPool[0], label: '推薦最經濟方案', badge: '最經濟', id: 'econ' });
    seenKeys.add(makeKey(passingPool[0]));

    // 2. Thinnest base plate (lowest tp)
    const thinnest = [...passingPool].sort(
      (a, b) =>
        a.input.plateThicknessMm - b.input.plateThicknessMm || a.score - b.score
    )[0];
    if (thinnest && !seenKeys.has(makeKey(thinnest))) {
      finalists.push({ cand: thinnest, label: '最薄底板方案', badge: '薄板優先', id: 'thin' });
      seenKeys.add(makeKey(thinnest));
    }

    // 3. Fewest anchors (simplest installation)
    const fewestAnchors = [...passingPool].sort(
      (a, b) =>
        a.fastResult.totalAnchorCount - b.fastResult.totalAnchorCount || a.score - b.score
    )[0];
    if (fewestAnchors && !seenKeys.has(makeKey(fewestAnchors))) {
      finalists.push({ cand: fewestAnchors, label: '精簡錨栓方案', badge: '最少支數', id: 'few-anchors' });
      seenKeys.add(makeKey(fewestAnchors));
    }

    // Also verify next runner-ups in case fine mesh fails the top 1
    for (const extra of passingPool.slice(1, 5)) {
      if (finalists.length >= 4) break;
      const k = makeKey(extra);
      if (!seenKeys.has(k)) {
        finalists.push({ cand: extra, label: '備選經濟方案', badge: '備選', id: `alt-${finalists.length}` });
        seenKeys.add(k);
      }
    }

    for (const f of finalists) {
      const v = verifyCandidate(f.cand, f.label, f.badge, f.id);
      if (isResultPassing(v.result, target)) {
        verifiedPass.push(v);
      }
    }
    verifiedPass.sort((a, b) => a.score - b.score);
  }

  const diagnostics: string[] = [];
  if (verifiedPass.length === 0) {
    const fallback = bestEffort
      ? verifyCandidate(bestEffort, '最接近可行方案（尚未完全達標）', '參考方案', 'fallback')
      : null;
    if (fallback) {
      const r = fallback.result;
      if (r.bearingRatio > target || (r.femSupportMode === 'winkler' && r.femWinklerBearingRatio > target)) {
        diagnostics.push('混凝土承壓應力偏高：建議取消「鎖定基座尺寸」以放大底板與基座，或提高混凝土強度 fc\'。');
      }
      if (r.concreteCh17.governingTensionRatio > target) {
        diagnostics.push(
          `第 17 章拉力控制（${r.concreteCh17.governingTensionMode}）：建議取消「鎖定基座尺寸」增加埋深 hef 與邊距 ca，或配置輔助鋼筋。`
        );
      }
      if (r.concreteCh17.governingShearRatio > target || r.shearRatio > target) {
        diagnostics.push('剪力控制：建議勾選「剪力不足時自動啟用剪力榫」，或加大基座邊距與錨栓規格。');
      }
      if (r.plateThicknessRatio > target) {
        diagnostics.push('底板厚度需求超過 120 mm 上限：建議提高底板鋼材等級（如 SM570）或增設加勁肋。');
      }
      return {
        success: false,
        best: fallback,
        alternatives: [fallback],
        evaluatedCount,
        elapsedMs: performance.now() - t0,
        diagnostics,
      };
    }
    diagnostics.push('在目前鎖定條件下找不到合適的底板與錨栓幾何組合，建議取消鎖定基座或錨栓直徑後重試。');
    return {
      success: false,
      best: null,
      alternatives: [],
      evaluatedCount,
      elapsedMs: performance.now() - t0,
      diagnostics,
    };
  }

  // Keep up to 3 distinct verified passing schemes
  const top3 = verifiedPass.slice(0, 3);
  top3[0] = { ...top3[0], label: '推薦最經濟方案', badge: '推薦最經濟' };

  return {
    success: true,
    best: top3[0],
    alternatives: top3,
    evaluatedCount,
    elapsedMs: performance.now() - t0,
    diagnostics,
  };
}
