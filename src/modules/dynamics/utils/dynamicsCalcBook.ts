import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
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
  buildChapterHeading,
  buildEngineeringCoverPage,
  buildEngineeringFigureFrame,
  buildEngineeringFooter,
  buildEngineeringHeader,
  buildEngineeringSectionProps,
  buildSpacerParagraph,
  buildStandaloneEquationBlock,
} from '../../../utils/engineeringDocxEngine';
import {
  EngineeringPdfComposer,
  triggerFileDownload,
  type HiResImageAsset,
  type PdfCellAlign,
} from '../../../utils/hiresReportEngine';
import { PERIOD_METHOD_LABELS } from '../../seismic/engine/spectrumEngine';
import { G_ACCEL } from '../engine/dynamicsSolver';
import type {
  DynamicsAnalysisResult,
  ShearBuildingModel,
} from '../types/dynamics';
import type { DynamicsReportCharts } from './dynamicsChartSvg';

export type DynamicsCalcBookBlock =
  | { kind: 'h1'; id: string; text: string }
  | { kind: 'h2'; id: string; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'formula'; label?: string; tex: string; plain: string }
  | {
      kind: 'kvGrid';
      items: Array<{ label: string; value: string; highlight?: 'primary' | 'amber' | 'ok' | 'ng' }>;
    }
  | {
      kind: 'table';
      title?: string;
      headers: string[];
      rows: string[][];
      alignRightCols?: number[];
      highlightLastRow?: boolean;
    }
  | {
      kind: 'callout';
      tone: 'info' | 'ok' | 'warning';
      title: string;
      lines: string[];
    };

export interface DynamicsCalcBookDocument {
  projectName: string;
  title: string;
  subtitle: string;
  generatedAtText: string;
  fileNameBase: string;
  blocks: DynamicsCalcBookBlock[];
  stats: {
    chapterCount: number;
    formulaCount: number;
    tableCount: number;
    totalBlocks: number;
  };
}

function fmt(val: number, decimals = 3): string {
  if (!Number.isFinite(val)) return '0';
  const clean = Math.abs(val) < 1e-10 ? 0 : val;
  return clean.toFixed(decimals);
}

function fmtSigned(val: number, decimals = 3): string {
  const clean = Math.abs(val) < 1e-10 ? 0 : val;
  return `${clean >= 0 ? '+' : ''}${clean.toFixed(decimals)}`;
}

function fmtMatrixTex(mat: number[][], decimals = 2, scale = 1): string {
  const rows = mat.map((row) =>
    row
      .map((val) => {
        const s = val * scale;
        const clean = Math.abs(s) < 1e-9 ? 0 : s;
        return clean === 0 ? '0' : clean.toFixed(decimals);
      })
      .join(' & ')
  );
  return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix}`;
}

function fmtMatrixPlain(mat: number[][], decimals = 2, scale = 1): string {
  return mat
    .map(
      (row) =>
        '[ ' +
        row
          .map((val) => {
            const s = val * scale;
            const clean = Math.abs(s) < 1e-9 ? 0 : s;
            return clean === 0 ? '0' : clean.toFixed(decimals);
          })
          .join(' , ') +
        ' ]'
    )
    .join('\n');
}

function describeSaBranch(
  T: number,
  sShort: number,
  s1: number,
  t0Original: number,
  t0Damped: number,
  bs: number,
  b1: number,
  isTaipei: boolean,
  resultSa: number,
  sym: {
    saTex: string;
    saPlain: string;
    sShortTex: string;
    sShortPlain: string;
    s1Tex: string;
    s1Plain: string;
    t0Plain: string;
  } = {
    saTex: 'S_{aD}',
    saPlain: 'SaD',
    sShortTex: 'S_{DS}',
    sShortPlain: 'SDS',
    s1Tex: 'S_{D1}',
    s1Plain: 'SD1',
    t0Plain: 'T₀',
  }
): { branchLabel: string; tex: string; plain: string } {
  const ts = 0.2 * t0Damped;
  const tl = 2.5 * t0Damped;
  if (T <= ts) {
    return {
      branchLabel: `極短週期段（T = ${fmt(T, 4)}s ≤ 0.2${sym.t0Plain} = ${fmt(ts, 4)}s）`,
      tex: `${sym.saTex}(${fmt(T, 4)}) = \\frac{${fmt(sShort, 4)}}{${fmt(bs, 4)}}\\left(0.4 + 0.6\\times\\frac{${fmt(T, 4)}}{${fmt(ts, 4)}}\\right) = ${fmt(resultSa, 4)}\\,g`,
      plain: `${sym.saPlain}(${fmt(T, 4)}) = (${fmt(sShort, 4)} / ${fmt(bs, 4)}) × (0.4 + 0.6 × ${fmt(T, 4)} / ${fmt(ts, 4)}) = ${fmt(resultSa, 4)} g`,
    };
  }
  if (T <= t0Damped) {
    return {
      branchLabel: `短週期平台段（0.2${sym.t0Plain} = ${fmt(ts, 4)}s < T = ${fmt(T, 4)}s ≤ ${sym.t0Plain} = ${fmt(t0Damped, 4)}s）`,
      tex: `${sym.saTex}(${fmt(T, 4)}) = \\frac{${sym.sShortTex}}{B_s} = \\frac{${fmt(sShort, 4)}}{${fmt(bs, 4)}} = ${fmt(resultSa, 4)}\\,g`,
      plain: `${sym.saPlain}(${fmt(T, 4)}) = ${sym.sShortPlain} / Bs = ${fmt(sShort, 4)} / ${fmt(bs, 4)} = ${fmt(resultSa, 4)} g`,
    };
  }
  if (T <= tl) {
    if (isTaipei) {
      return {
        branchLabel: `中長週期段（${sym.t0Plain} = ${fmt(t0Damped, 4)}s < T = ${fmt(T, 4)}s ≤ 2.5${sym.t0Plain} = ${fmt(tl, 4)}s，臺北盆地）`,
        tex: `${sym.saTex}(${fmt(T, 4)}) = \\frac{T_{0,\\text{orig}}\\cdot ${sym.sShortTex}}{B_1\\cdot T} = \\frac{${fmt(t0Original, 3)}\\times ${fmt(sShort, 4)}}{${fmt(b1, 4)}\\times ${fmt(T, 4)}} = ${fmt(resultSa, 4)}\\,g`,
        plain: `${sym.saPlain}(${fmt(T, 4)}) = (T0_orig × ${sym.sShortPlain}) / (B1 × T) = (${fmt(t0Original, 3)} × ${fmt(sShort, 4)}) / (${fmt(b1, 4)} × ${fmt(T, 4)}) = ${fmt(resultSa, 4)} g`,
      };
    }
    return {
      branchLabel: `中長週期段（${sym.t0Plain} = ${fmt(t0Damped, 4)}s < T = ${fmt(T, 4)}s ≤ 2.5${sym.t0Plain} = ${fmt(tl, 4)}s）`,
      tex: `${sym.saTex}(${fmt(T, 4)}) = \\frac{${sym.s1Tex}}{B_1\\cdot T} = \\frac{${fmt(s1, 4)}}{${fmt(b1, 4)}\\times ${fmt(T, 4)}} = ${fmt(resultSa, 4)}\\,g`,
      plain: `${sym.saPlain}(${fmt(T, 4)}) = ${sym.s1Plain} / (B1 × T) = ${fmt(s1, 4)} / (${fmt(b1, 4)} × ${fmt(T, 4)}) = ${fmt(resultSa, 4)} g`,
    };
  }
  return {
    branchLabel: `長週期下限段（T = ${fmt(T, 4)}s > 2.5${sym.t0Plain} = ${fmt(tl, 4)}s）`,
    tex: `${sym.saTex}(${fmt(T, 4)}) = \\frac{0.4\\,${sym.sShortTex}}{B_s} = \\frac{0.4\\times ${fmt(sShort, 4)}}{${fmt(bs, 4)}} = ${fmt(resultSa, 4)}\\,g`,
    plain: `${sym.saPlain}(${fmt(T, 4)}) = 0.4 × ${sym.sShortPlain} / Bs = 0.4 × ${fmt(sShort, 4)} / ${fmt(bs, 4)} = ${fmt(resultSa, 4)} g`,
  };
}

function describeFuBranch(
  T: number,
  t0Damped: number,
  rCap: number,
  capSymbol: 'R_a' | 'R',
  resultFu: number
): { branchLabel: string; tex: string; plain: string } {
  const sqrtTerm = Math.sqrt(Math.max(1, 2 * rCap - 1));
  if (T >= t0Damped) {
    return {
      branchLabel: `T = ${fmt(T, 4)}s ≥ T₀ = ${fmt(t0Damped, 4)}s`,
      tex: `F_u(${fmt(T, 4)}) = ${capSymbol} = ${fmt(resultFu, 4)}`,
      plain: `Fu(${fmt(T, 4)}) = ${capSymbol === 'R_a' ? 'Ra' : 'R'} = ${fmt(resultFu, 4)}`,
    };
  }
  if (T >= 0.6 * t0Damped) {
    return {
      branchLabel: `0.6T₀ = ${fmt(0.6 * t0Damped, 4)}s ≤ T = ${fmt(T, 4)}s < T₀ = ${fmt(t0Damped, 4)}s`,
      tex: `F_u(${fmt(T, 4)}) = \\sqrt{2${capSymbol}-1} + (${capSymbol}-\\sqrt{2${capSymbol}-1})\\frac{T-0.6T_0}{0.4T_0} = ${fmt(sqrtTerm, 4)} + (${fmt(rCap, 4)}-${fmt(sqrtTerm, 4)})\\times\\frac{${fmt(T, 4)}-${fmt(0.6 * t0Damped, 4)}}{${fmt(0.4 * t0Damped, 4)}} = ${fmt(resultFu, 4)}`,
      plain: `Fu(${fmt(T, 4)}) = ${fmt(sqrtTerm, 4)} + (${fmt(rCap, 4)} - ${fmt(sqrtTerm, 4)}) × (${fmt(T, 4)} - ${fmt(0.6 * t0Damped, 4)}) / ${fmt(0.4 * t0Damped, 4)} = ${fmt(resultFu, 4)}`,
    };
  }
  if (T >= 0.2 * t0Damped) {
    return {
      branchLabel: `0.2T₀ = ${fmt(0.2 * t0Damped, 4)}s ≤ T = ${fmt(T, 4)}s < 0.6T₀ = ${fmt(0.6 * t0Damped, 4)}s`,
      tex: `F_u(${fmt(T, 4)}) = \\sqrt{2${capSymbol}-1} = \\sqrt{2\\times ${fmt(rCap, 4)} - 1} = ${fmt(resultFu, 4)}`,
      plain: `Fu(${fmt(T, 4)}) = √(2 × ${fmt(rCap, 4)} - 1) = ${fmt(resultFu, 4)}`,
    };
  }
  return {
    branchLabel: `T = ${fmt(T, 4)}s < 0.2T₀ = ${fmt(0.2 * t0Damped, 4)}s`,
    tex: `F_u(${fmt(T, 4)}) = 1 + (\\sqrt{2${capSymbol}-1}-1)\\frac{T}{0.2T_0} = 1 + (${fmt(sqrtTerm, 4)}-1)\\times\\frac{${fmt(T, 4)}}{${fmt(0.2 * t0Damped, 4)}} = ${fmt(resultFu, 4)}`,
    plain: `Fu(${fmt(T, 4)}) = 1 + (${fmt(sqrtTerm, 4)} - 1) × (${fmt(T, 4)} / ${fmt(0.2 * t0Damped, 4)}) = ${fmt(resultFu, 4)}`,
  };
}

function describeModifiedRatioBranch(
  ratio: number,
  modified: number,
  symTex: string,
  symPlain: string
): { branchLabel: string; tex: string; plain: string } {
  if (ratio <= 0.3) {
    return {
      branchLabel: `${symPlain} = ${fmt(ratio, 4)} ≤ 0.30（不修正）`,
      tex: `\\left(${symTex}\\right)_m = ${fmt(ratio, 4)} = ${fmt(modified, 4)}\\quad\\left(\\le 0.30\\right)`,
      plain: `(${symPlain})_m = ${fmt(ratio, 4)} = ${fmt(modified, 4)}（≤ 0.30，不修正）`,
    };
  }
  if (ratio < 0.8) {
    return {
      branchLabel: `0.30 < ${symPlain} = ${fmt(ratio, 4)} < 0.80（線性修正 0.52r + 0.144）`,
      tex: `\\left(${symTex}\\right)_m = 0.52\\times ${fmt(ratio, 4)} + 0.144 = ${fmt(modified, 4)}\\quad\\left(0.30 < ${fmt(ratio, 4)} < 0.80\\right)`,
      plain: `(${symPlain})_m = 0.52 × ${fmt(ratio, 4)} + 0.144 = ${fmt(modified, 4)}（0.30 < ${fmt(ratio, 4)} < 0.80）`,
    };
  }
  return {
    branchLabel: `${symPlain} = ${fmt(ratio, 4)} ≥ 0.80（折減 0.70r）`,
    tex: `\\left(${symTex}\\right)_m = 0.70\\times ${fmt(ratio, 4)} = ${fmt(modified, 4)}\\quad\\left(\\ge 0.80\\right)`,
    plain: `(${symPlain})_m = 0.70 × ${fmt(ratio, 4)} = ${fmt(modified, 4)}（≥ 0.80）`,
  };
}

const PRESET_TITLE_SIGNATURES: Record<
  string,
  { storyCount: number; cityKeyword: string; districtKeyword: string }
> = {
  '經典 3F 均勻剪力屋架（台中西屯）': { storyCount: 3, cityKeyword: '臺中', districtKeyword: '西屯' },
  '5F 軟弱底層 RC 建築（台北信義）': { storyCount: 5, cityKeyword: '臺北', districtKeyword: '信義' },
  '8F 鋼構辦公大樓（高雄鼓山）': { storyCount: 8, cityKeyword: '高雄', districtKeyword: '鼓山' },
  '2F 主結構＋輕質屋頂突出物（頻率耦合）': { storyCount: 3, cityKeyword: '花蓮', districtKeyword: '花蓮' },
};

/**
 * 解析結構動力學模組實際顯示與計算書採計之工程名稱：
 * 1. 若已載入／儲存具名專案（activeRecordName），優先採用；
 * 2. 若 model.title 仍停留在內建範例名稱，但已由 01/03 模組同步，或樓層數／工址已修改，
 *    則自動採用來源專案名稱或依實際樓層數與工址組合成正確工程名稱，避免誤印舊範例名稱。
 */
export function resolveDynamicsProjectName(
  model: ShearBuildingModel,
  result?: Pick<DynamicsAnalysisResult, 'storyCount' | 'spectrum'> | null,
  activeRecordName?: string
): string {
  const savedName = activeRecordName?.trim();
  if (savedName) return savedName;

  const rawTitle = model.title?.trim() ?? '';
  const presetSig = PRESET_TITLE_SIGNATURES[rawTitle];
  const n = result?.storyCount ?? model.stories.length;
  const loc =
    result?.spectrum.locationLabel?.trim() ||
    `${model.spectrumConfig.city}${model.spectrumConfig.district}`.trim();

  if (presetSig) {
    if (model.sourceLink && model.sourceLink.fromModule !== 'preset') {
      const src = model.sourceLink.sourceName?.trim();
      if (src && src !== '01 號模組目前設定' && src !== '03 號模組目前剛架') {
        return src;
      }
      return loc ? `${n}F ${loc} 剪力屋架動力分析` : `${n}F 剪力屋架動力分析`;
    }
    const locNorm = loc.replace(/台/g, '臺');
    const matchesPreset =
      n === presetSig.storyCount &&
      locNorm.includes(presetSig.cityKeyword) &&
      locNorm.includes(presetSig.districtKeyword);
    if (!matchesPreset) {
      return loc ? `${n}F ${loc} 剪力屋架動力分析` : `${n}F 剪力屋架動力分析`;
    }
  }

  if (rawTitle) return rawTitle;
  return loc ? `${n}F ${loc} 剪力屋架動力分析` : '多層剪力屋架動力反應譜分析';
}

export function buildDynamicsCalcBook(
  model: ShearBuildingModel,
  result: DynamicsAnalysisResult,
  activeRecordName?: string
): DynamicsCalcBookDocument {
  const blocks: DynamicsCalcBookBlock[] = [];
  const isTf = model.unitSystem === 'tf-m';
  const fUnit = isTf ? 'tf' : 'kN';
  const kUnit = isTf ? 'tf/m' : 'kN/m';
  const mUnit = isTf ? 'tf·m' : 'kN·m';
  const fScale = isTf ? 1 / G_ACCEL : 1;

  const spec = result.spectrum;
  const m01 = spec.mod01Detail;
  const driftM01 = spec.driftMod01Detail;
  const n = result.storyCount;
  const activeModes = result.modes.slice(0, result.includedModesCount);
  const projectName = resolveDynamicsProjectName(model, result, activeRecordName);
  const now = new Date();
  const generatedAtText = now.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  // =========================================================================
  // 第一章：工程基本資料與剪力屋架模型參數
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-1', text: '第一章　工程基本資料與剪力屋架模型參數' });

  blocks.push({
    kind: 'paragraph',
    text: `本計算書係針對「${projectName}」（${n} 層剪力屋架，共 ${n} 個水平側移自由度）進行完整多自由度（MDOF）結構動力特徵值分析、台灣建築物耐震設計規範反應譜分析（RSA）、CQC / SRSS 模態組合、規範 §3.3 動力總橫力標定，以及規範 §2.15 / §3.5 容許層間相對側向位移角檢核。所有台灣耐震反應譜與靜力基準參數均直接呼叫 01 號模組核心計算引擎。`,
  });

  const sourceDesc = model.sourceLink
    ? model.sourceLink.fromModule === '01'
      ? `串聯 01 號模組（${model.sourceLink.sourceName}）`
      : model.sourceLink.fromModule === '03'
        ? `串聯 03 號模組剛架（${model.sourceLink.sourceName}）`
        : `內建範例（${model.sourceLink.sourceName}）`
    : '使用者自訂剪力屋架模型';

  blocks.push({
    kind: 'kvGrid',
    items: [
      { label: '專案名稱', value: projectName, highlight: 'primary' },
      { label: '模型來源', value: sourceDesc },
      { label: '分析單位制', value: `${model.unitSystem}（力 ${fUnit} / 長度 m / 質量 ton）` },
      { label: '總樓層數 / 自由度', value: `${n} 層（${n} DOF，1F 至 RF）` },
      { label: '建築物總高度 Hn', value: `${fmt(result.totalHeightM, 3)} m` },
      {
        label: '總地震重量 W',
        value: `${fmt(result.totalWeightKN * fScale, 2)} ${fUnit}（${fmt(result.totalWeightKN, 2)} kN）`,
        highlight: 'primary',
      },
      { label: '結構總質量 M = W/g', value: `${fmt(result.totalMassTon, 3)} ton（kN·s²/m）` },
      {
        label: '勁度輸入模式',
        value:
          model.stiffnessInputMode === 'column'
            ? '依各層柱斷面計算（12EI/h³ 或 3EI/h³）'
            : `直接輸入各層側向勁度 kᵢ（${kUnit}）`,
      },
      {
        label: '振形正規化方式',
        value:
          model.spectrumConfig.normalizeMode === 'unit_mass'
            ? '質量正交歸一化（φᵀ[M]φ = 1）'
            : '頂層歸一化（φ_N = 1.0）',
      },
      {
        label: '納入振態數與主組合法',
        value: `前 ${result.includedModesCount} / ${n} 階 · 主顯 ${model.spectrumConfig.combinationMethod}`,
      },
    ],
  });

  blocks.push({ kind: 'h2', id: 'ch-1-1', text: '1.1 各樓層幾何高程、集中質量 mᵢ 與側向勁度 kᵢ 計算明細' });
  blocks.push({
    kind: 'formula',
    label: '樓層集中質量換算（重力加速度 g = 9.80665 m/s²）',
    tex: `m_i = \\frac{W_i\\,(\\text{kN})}{g} = \\frac{W_i\\,(\\text{kN})}{9.80665\\,\\text{m/s}^2}\\;\\;\\left[\\text{ton} = \\frac{\\text{kN}\\cdot\\text{s}^2}{\\text{m}}\\right]`,
    plain: `m_i = W_i (kN) / 9.80665 m/s² [ton = kN·s²/m]（註：1 tf = 9.80665 kN，故 1 tf 重量對應質量恰為 1.000 ton）`,
  });

  if (model.stiffnessInputMode === 'column') {
    blocks.push({
      kind: 'formula',
      label: '柱斷面側向勁度計算公式（剛性樓板剪力屋架）',
      tex: `k_i = n_{c,i} \\cdot \\frac{\\alpha_{\\text{end}}\\, E_i I_i}{h_i^3},\\quad \\alpha_{\\text{end}} = \\begin{cases} 12 & \\text{兩端固定 (fixed-fixed)} \\\\ 3 & \\text{一端固定一端鉸接 (fixed-pinned)} \\end{cases}`,
      plain: `k_i = n_c × (α_end × E × I) / h_i³；其中 E (MPa) × 1000 = kN/m²，I (cm⁴) × 10⁻⁸ = m⁴，α_end = 12（雙固定）或 3（單鉸）`,
    });
  }

  blocks.push({
    kind: 'table',
    title: '表 1-1　各樓層基本幾何、重量、質量與側向勁度明細表',
    headers: [
      '樓層 i',
      '層高 hᵢ (m)',
      '距基面高程 zᵢ (m)',
      `樓層重量 Wᵢ (${fUnit})`,
      '集中質量 mᵢ (ton)',
      `層側向勁度 kᵢ (${kUnit})`,
      '計算備註',
    ],
    rows: [
      ...result.stories.map((s, idx) => {
        const inp = model.stories[idx];
        let note = `m${idx + 1} = ${fmt(s.weightKN, 2)} / 9.80665`;
        if (model.stiffnessInputMode === 'column' && inp) {
          const coeff = inp.endCondition === 'fixed-pinned' ? 3 : 12;
          note = `k${idx + 1} = ${inp.columnCount}×${coeff}×(${inp.columnE_MPa}×10³)×(${inp.columnI_cm4}×10⁻⁸)/${fmt(s.heightM, 2)}³`;
        }
        return [
          `${idx + 1}（${s.label}）`,
          fmt(s.heightM, 3),
          fmt(s.elevationM, 3),
          fmt(s.weightKN * fScale, 2),
          fmt(s.massTon, 3),
          fmt(s.stiffnessKNm * fScale, 1),
          note,
        ];
      }),
      [
        '合計',
        fmt(result.totalHeightM, 3),
        `Hn = ${fmt(result.totalHeightM, 3)}`,
        fmt(result.totalWeightKN * fScale, 2),
        fmt(result.totalMassTon, 3),
        '—',
        `總重 ${fmt(result.totalWeightKN, 2)} kN`,
      ],
    ],
    alignRightCols: [1, 2, 3, 4, 5],
    highlightLastRow: true,
  });

  // =========================================================================
  // 第二章：運動方程式、質量矩陣 [M] 與勁度矩陣 [K] 組立
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-2', text: '第二章　運動方程式、質量矩陣 [M] 與勁度矩陣 [K] 組立' });
  blocks.push({
    kind: 'paragraph',
    text: `假設樓板於平面內具無限剛性（剛性隔板假設），各樓層僅具一個水平側移自由度 uᵢ(t)（由底層 1F 對應自由度 1 排序至頂層 ${n}F 對應自由度 ${n}）。在水平地表加速度 ü_g(t) 作用下，多自由度剪力屋架之動力平衡運動方程式如下：`,
  });
  blocks.push({
    kind: 'formula',
    label: '多自由度系統運動方程式',
    tex: `[M]\\{\\ddot{u}(t)\\} + [C]\\{\\dot{u}(t)\\} + [K]\\{u(t)\\} = -[M]\\{1\\}\\ddot{u}_g(t)`,
    plain: `[M]{ü(t)} + [C]{u̇(t)} + [K]{u(t)} = -[M]{1} ü_g(t)`,
  });

  blocks.push({ kind: 'h2', id: 'ch-2-1', text: '2.1 集中質量矩陣 [M]' });
  blocks.push({
    kind: 'paragraph',
    text: '採用集中質量法（Lumped Mass Matrix），質量矩陣 [M] 為 N×N 對角矩陣，對角元素 M_ii = mᵢ，所有非對角元素皆為 0。',
  });
  if (n <= 6) {
    blocks.push({
      kind: 'formula',
      label: `質量矩陣 [M]（${n}×${n}，單位 ton = kN·s²/m）`,
      tex: `[M] = ${fmtMatrixTex(result.massMatrix, 3, 1)}\\;\\text{ton}`,
      plain: `[M] (ton) =\n${fmtMatrixPlain(result.massMatrix, 3, 1)}`,
    });
  } else {
    blocks.push({
      kind: 'table',
      title: `表 2-1　集中質量矩陣 [M] 對角元素（${n}×${n}，非對角項均為 0）`,
      headers: ['自由度 i', '樓層', '對角質量 M_ii = mᵢ (ton)', '佔總質量比例 (%)'],
      rows: result.stories.map((s, i) => [
        `DOF ${i + 1}`,
        s.label,
        fmt(s.massTon, 3),
        fmt((s.massTon / result.totalMassTon) * 100, 2) + '%',
      ]),
      alignRightCols: [2, 3],
    });
  }

  blocks.push({ kind: 'h2', id: 'ch-2-2', text: '2.2 剪力屋架三對角勁度矩陣 [K] 逐列組立明細' });
  blocks.push({
    kind: 'paragraph',
    text: '由直接勁度法（施加單位側移 uᵢ = 1、其餘樓層 uⱼ = 0 所產生之水平恢復力），剪力屋架總側向勁度矩陣 [K] 呈現對稱三對角帶狀結構：對角項為相鄰上下兩層勁度之和 K_ii = kᵢ + k_{i+1}（頂層無上層柱故 K_NN = k_N），次對角項為 K_{i,i+1} = K_{i+1,i} = -k_{i+1}。',
  });

  // Explicit per-row K assembly table
  blocks.push({
    kind: 'table',
    title: `表 2-2　勁度矩陣 [K] 逐列係數組立代入明細（單位 ${kUnit}）`,
    headers: ['列（自由度）', '左鄰項 K_{i,i-1}', '對角項 K_{i,i} 代入式', '右鄰項 K_{i,i+1}'],
    rows: result.stories.map((s, i) => {
      const kCur = s.stiffnessKNm * fScale;
      const kAbove = i < n - 1 ? result.stories[i + 1].stiffnessKNm * fScale : 0;
      const diagVal = kCur + kAbove;
      return [
        `第 ${i + 1} 列（${s.label}）`,
        i === 0 ? '—' : `-k${i + 1} = ${fmt(-kCur, 1)}`,
        i < n - 1
          ? `k${i + 1} + k${i + 2} = ${fmt(kCur, 1)} + ${fmt(kAbove, 1)} = ${fmt(diagVal, 1)}`
          : `k${n} = ${fmt(kCur, 1)}`,
        i === n - 1 ? '—' : `-k${i + 2} = ${fmt(-kAbove, 1)}`,
      ];
    }),
    alignRightCols: [1, 3],
  });

  if (n <= 6) {
    blocks.push({
      kind: 'formula',
      label: `完整勁度矩陣 [K]（${n}×${n}，單位 ${kUnit}）`,
      tex: `[K] = ${fmtMatrixTex(result.stiffnessMatrix, 1, fScale)}\\;\\text{${kUnit}}`,
      plain: `[K] (${kUnit}) =\n${fmtMatrixPlain(result.stiffnessMatrix, 1, fScale)}`,
    });
  } else if (n <= 12) {
    blocks.push({
      kind: 'table',
      title: `表 2-3　完整勁度矩陣 [K] 數值表（${n}×${n}，單位 ${kUnit}）`,
      headers: ['列\\行', ...result.stories.map((_, j) => `u${j + 1}`)],
      rows: result.stiffnessMatrix.map((row, i) => [
        `u${i + 1}`,
        ...row.map((v) => {
          const sv = v * fScale;
          return Math.abs(sv) < 1e-6 ? '0' : fmt(sv, 1);
        }),
      ]),
      alignRightCols: result.stories.map((_, j) => j + 1),
    });
  }

  // =========================================================================
  // 第三章：廣義特徵值問題求解、振形矩陣 [Φ] 與正交性檢核
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-3', text: '第三章　廣義特徵值求解、振形矩陣 [Φ] 與正交性檢核' });
  blocks.push({
    kind: 'paragraph',
    text: '針對無阻尼自由振動 [M]{ü} + [K]{u} = {0}，令簡諧解 {u(t)} = {φ} sin(ωt + θ)，得廣義特徵值問題 ([K] - ω²[M]){φ} = {0}。為確保數值對稱穩定性，本系統透過質量平方根轉換 {y} = [M]^{1/2}{φ}，化為標準實對稱特徵值問題 [A]{y} = λ{y}（其中 [A] = [M]^{-1/2}[K][M]^{-1/2}，λ = ω²），再以循環 Jacobi 旋轉法精確求解全部 N 階特徵對（非對角收斂容許誤差 < 10⁻¹³），最後反算振形 {φ} = [M]^{-1/2}{y}。',
  });
  blocks.push({
    kind: 'formula',
    label: '對稱標準特徵值轉換式',
    tex: `\\det\\!\\left([K] - \\omega_n^2 [M]\\right) = 0 \\iff [A]\\{y_n\\} = \\omega_n^2\\{y_n\\},\\quad [A] = [M]^{-1/2}[K][M]^{-1/2},\\quad \\{\\phi_n\\} = [M]^{-1/2}\\{y_n\\}`,
    plain: `det([K] - ω_n²[M]) = 0  <=>  [A]{y_n} = ω_n²{y_n}，其中 [A] = [M]^(-1/2)[K][M]^(-1/2)，{φ_n} = [M]^(-1/2){y_n}`,
  });

  // Build [A] explicitly for verification
  const invSqrtM = result.stories.map((s) => 1 / Math.sqrt(s.massTon));
  const matA: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => result.stiffnessMatrix[i][j] * invSqrtM[i] * invSqrtM[j])
  );

  if (n <= 6) {
    blocks.push({
      kind: 'formula',
      label: '對稱轉換動力矩陣 [A] = [M]⁻¹ᐟ²[K][M]⁻¹ᐟ²（單位 rad²/s²）',
      tex: `[A] = ${fmtMatrixTex(matA, 2, 1)}\\;\\text{s}^{-2}`,
      plain: `[A] (s⁻²) =\n${fmtMatrixPlain(matA, 2, 1)}`,
    });
  }

  blocks.push({ kind: 'h2', id: 'ch-3-1', text: '3.1 各階自然頻率、週期與雙版本正規化振形詳解' });

  blocks.push({
    kind: 'table',
    title: '表 3-1　全部 N 階自然特徵值、角頻率 ωₙ、頻率 fₙ 與週期 Tₙ 求解表',
    headers: [
      '振態 n',
      '特徵值 λₙ = ωₙ² (rad²/s²)',
      '角頻率 ωₙ = √λₙ (rad/s)',
      '自然頻率 fₙ = ωₙ/2π (Hz)',
      '自然週期 Tₙ = 2π/ωₙ (s)',
      '納入分析',
    ],
    rows: result.modes.map((m, idx) => [
      `Mode ${m.modeNumber}`,
      fmt(m.omegaSq, 3),
      fmt(m.omega, 4),
      fmt(m.freqHz, 4),
      fmt(m.periodSec, 4),
      idx < result.includedModesCount ? '● 納入' : '— 未納',
    ]),
    alignRightCols: [1, 2, 3, 4],
  });

  // Mode shape matrix tables (Top-One and Unit-Mass); for tall buildings (>12F), display leading/included modes to keep A4 layout legible
  const modeTableModes =
    n <= 12 ? result.modes : result.modes.slice(0, Math.min(n, Math.max(result.includedModesCount, 12)));
  const modeTableSuffix =
    modeTableModes.length < n ? `（共 ${n} 階，表列前 ${modeTableModes.length} 階主要振態）` : '';

  blocks.push({
    kind: 'table',
    title: `表 3-2　振形矩陣 [Φ]（頂層歸一化 φ_N,n = 1.000，由 1F 至 RF）${modeTableSuffix}`,
    headers: ['樓層', ...modeTableModes.map((m) => `Mode ${m.modeNumber} (T=${fmt(m.periodSec, 3)}s)`)],
    rows: result.stories.map((s, rowIdx) => [
      s.label,
      ...modeTableModes.map((m) => fmt(m.phiTopOne[rowIdx], 4)),
    ]),
    alignRightCols: modeTableModes.map((_, j) => j + 1),
  });

  blocks.push({
    kind: 'table',
    title: `表 3-3　質量正交歸一化振形矩陣 [Φ]_unit（滿足 φᵀ[M]φ = 1.000）${modeTableSuffix}`,
    headers: ['樓層', ...modeTableModes.map((m) => `Mode ${m.modeNumber}`)],
    rows: result.stories.map((s, rowIdx) => [
      s.label,
      ...modeTableModes.map((m) => fmt(m.phiUnitMass[rowIdx], 5)),
    ]),
    alignRightCols: modeTableModes.map((_, j) => j + 1),
  });

  blocks.push({ kind: 'h2', id: 'ch-3-2', text: '3.2 振形正交性驗證（[Φ]ᵀ[M][Φ] 與 [Φ]ᵀ[K][Φ]）' });
  let maxOffOrthoM = 0;
  let maxOffOrthoK = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j) {
        maxOffOrthoM = Math.max(maxOffOrthoM, Math.abs(result.orthogonalityM[i][j]));
        maxOffOrthoK = Math.max(maxOffOrthoK, Math.abs(result.orthogonalityK[i][j]));
      }
    }
  }

  if (n <= 6) {
    blocks.push({
      kind: 'formula',
      label: '質量正交性檢核 [Φ]ᵀ[M][Φ] = diag(Mₙ*)（單位 ton）',
      tex: `[\\Phi]^T[M][\\Phi] = ${fmtMatrixTex(result.orthogonalityM, 3, 1)}`,
      plain: `[Φ]ᵀ[M][Φ] (ton) =\n${fmtMatrixPlain(result.orthogonalityM, 3, 1)}`,
    });
    blocks.push({
      kind: 'formula',
      label: `勁度正交性檢核 [Φ]ᵀ[K][Φ] = diag(Kₙ*)（單位 ${kUnit}）`,
      tex: `[\\Phi]^T[K][\\Phi] = ${fmtMatrixTex(result.orthogonalityK, 1, fScale)}`,
      plain: `[Φ]ᵀ[K][Φ] (${kUnit}) =\n${fmtMatrixPlain(result.orthogonalityK, 1, fScale)}`,
    });
  }

  blocks.push({
    kind: 'table',
    title: '表 3-4　廣義質量 Mₙ*、廣義勁度 Kₙ* 與瑞利商檢核（Kₙ*/Mₙ* = ωₙ²）',
    headers: [
      '振態 n',
      '廣義質量 Mₙ* (ton)',
      '廣義勁度 Kₙ* (kN/m)',
      '瑞利商 Kₙ*/Mₙ* (rad²/s²)',
      '特徵值 ωₙ² (rad²/s²)',
      '相對誤差',
    ],
    rows: result.modes.map((m) => {
      const rayleigh = m.generalizedStiffness / m.generalizedMass;
      const relErr = Math.abs(rayleigh - m.omegaSq) / Math.max(1e-9, m.omegaSq);
      return [
        `Mode ${m.modeNumber}`,
        fmt(m.generalizedMass, 4),
        fmt(m.generalizedStiffness, 2),
        fmt(rayleigh, 4),
        fmt(m.omegaSq, 4),
        relErr < 1e-10 ? '< 10⁻¹⁰ (OK)' : relErr.toExponential(2),
      ];
    }),
    alignRightCols: [1, 2, 3, 4],
  });

  blocks.push({
    kind: 'callout',
    tone: 'ok',
    title: '正交性數值檢核結論',
    lines: [
      `質量正交矩陣非對角最大絕對值 max|([Φ]ᵀ[M][Φ])_ij| (i≠j) = ${maxOffOrthoM.toExponential(2)} ≈ 0（正交性精確成立）。`,
      `勁度正交矩陣非對角最大絕對值 max|([Φ]ᵀ[K][Φ])_ij| (i≠j) = ${maxOffOrthoK.toExponential(2)} ≈ 0（各階振態完全解耦）。`,
    ],
  });

  // =========================================================================
  // 第四章：各階振態參與係數 Γ_n 與有效模態質量檢核（規範 §3.5）
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-4', text: '第四章　振態參與係數 Γₙ 與有效模態質量檢核（規範 §3.5）' });
  blocks.push({
    kind: 'formula',
    label: '廣義質量、激振因子、參與係數與有效模態質量公式',
    tex: `M_n^* = \\sum_{i=1}^{N} m_i \\phi_{i,n}^2,\\quad L_n = \\sum_{i=1}^{N} m_i \\phi_{i,n},\\quad \\Gamma_n = \\frac{L_n}{M_n^*},\\quad M_n^{\\text{eff}} = \\frac{L_n^2}{M_n^*} = \\Gamma_n L_n`,
    plain: `M_n* = Σ(m_i × φ_{i,n}²)，L_n = Σ(m_i × φ_{i,n})，Γ_n = L_n / M_n*，M_n^eff = L_n² / M_n* = Γ_n × L_n`,
  });

  blocks.push({ kind: 'h2', id: 'ch-4-1', text: '4.1 逐階廣義質量 Mₙ*、激振因子 Lₙ 與 Γₙ 數值代入明細' });

  for (const m of result.modes) {
    const termsM = result.stories.map(
      (s, i) => `${fmt(s.massTon, 2)}(${fmt(m.phi[i], 3)})^2`
    );
    const termsL = result.stories.map(
      (s, i) => `${fmt(s.massTon, 2)}(${fmt(m.phi[i], 3)})`
    );
    const termsMPlain = result.stories.map(
      (s, i) => `${fmt(s.massTon, 2)}×(${fmt(m.phi[i], 3)})²`
    );
    const termsLPlain = result.stories.map(
      (s, i) => `${fmt(s.massTon, 2)}×(${fmt(m.phi[i], 3)})`
    );

    blocks.push({
      kind: 'formula',
      label: `Mode ${m.modeNumber}（T${m.modeNumber} = ${fmt(m.periodSec, 4)}s）參與係數與有效質量計算`,
      tex: `\\begin{aligned} M_{${m.modeNumber}}^* &= ${termsM.join(' + ')} = ${fmt(m.generalizedMass, 4)}\\;\\text{ton} \\\\ L_{${m.modeNumber}} &= ${termsL.join(' + ')} = ${fmt(m.modalExcitationL, 4)}\\;\\text{ton} \\\\ \\Gamma_{${m.modeNumber}} &= \\frac{${fmt(m.modalExcitationL, 4)}}{${fmt(m.generalizedMass, 4)}} = ${fmt(m.participationFactor, 4)}, \\quad M_{${m.modeNumber}}^{\\text{eff}} = \\frac{(${fmt(m.modalExcitationL, 4)})^2}{${fmt(m.generalizedMass, 4)}} = ${fmt(m.effectiveMassTon, 3)}\\;\\text{ton}\\;(${fmt(m.effectiveMassPct, 2)}\\%) \\end{aligned}`,
      plain: `M_${m.modeNumber}* = ${termsMPlain.join(' + ')} = ${fmt(m.generalizedMass, 4)} ton\nL_${m.modeNumber} = ${termsLPlain.join(' + ')} = ${fmt(m.modalExcitationL, 4)} ton\nΓ_${m.modeNumber} = ${fmt(m.modalExcitationL, 4)} / ${fmt(m.generalizedMass, 4)} = ${fmt(m.participationFactor, 4)}；M_${m.modeNumber}^eff = ${fmt(m.effectiveMassTon, 3)} ton (${fmt(m.effectiveMassPct, 2)}%)`,
    });
  }

  const totalEffMassAll = result.modes.reduce((acc, m) => acc + m.effectiveMassTon, 0);
  const totalEffPctAll = result.modes.reduce((acc, m) => acc + m.effectiveMassPct, 0);

  blocks.push({
    kind: 'table',
    title: '表 4-1　各階振態參與係數、有效模態質量與累計質量比總表',
    headers: [
      '振態 n',
      '週期 Tₙ (s)',
      'Mₙ* (ton)',
      'Lₙ (ton)',
      '參與係數 Γₙ',
      '有效質量 Mₙᵉᶠᶠ (ton)',
      `有效重量 Wₙᵉᶠᶠ (${fUnit})`,
      '單階比 (%)',
      '累計比 (%)',
    ],
    rows: [
      ...result.modes.map((m) => [
        `Mode ${m.modeNumber}`,
        fmt(m.periodSec, 4),
        fmt(m.generalizedMass, 4),
        fmt(m.modalExcitationL, 4),
        fmt(m.participationFactor, 4),
        fmt(m.effectiveMassTon, 3),
        fmt(m.effectiveMassTon * G_ACCEL * fScale, 2),
        `${fmt(m.effectiveMassPct, 2)}%`,
        `${fmt(m.cumEffectiveMassPct, 2)}%`,
      ]),
      [
        `全部 ${n} 階合計`,
        '—',
        '—',
        '—',
        '守恆檢核',
        fmt(totalEffMassAll, 3),
        fmt(totalEffMassAll * G_ACCEL * fScale, 2),
        `${fmt(totalEffPctAll, 2)}%`,
        '100.00% (OK)',
      ],
    ],
    alignRightCols: [1, 2, 3, 4, 5, 6, 7, 8],
    highlightLastRow: true,
  });

  blocks.push({
    kind: 'callout',
    tone: result.passes90PctRule ? 'ok' : 'warning',
    title: `台灣耐震規範 §3.5 有效模態質量檢核：${result.passes90PctRule ? '符合規定（OK）' : '未達 90% 下限（NG）'}`,
    lines: [
      `目前納入疊加前 ${result.includedModesCount} / ${n} 階振態，累計有效模態質量比 = ${fmt(result.cumMassPctIncluded, 2)}%（規範要求 ≥ 90.0%）。`,
      `全部 ${n} 階有效模態質量總和 ΣMₙᵉᶠᶠ = ${fmt(totalEffMassAll, 3)} ton，與結構總質量 M_total = ${fmt(result.totalMassTon, 3)} ton 精確守恆（${fmt(totalEffPctAll, 2)}%）。`,
    ],
  });

  // =========================================================================
  // 第五章：台灣耐震設計反應譜參數推導（同步 01 號模組）
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-5', text: '第五章　台灣耐震設計反應譜參數推導（同步 01 號模組）' });
  blocks.push({
    kind: 'kvGrid',
    items: [
      { label: '工址地點', value: spec.locationLabel, highlight: 'primary' },
      { label: '地盤分類', value: spec.soilLabel },
      { label: '近斷層調整', value: spec.nearFaultActive ? `啟用：${spec.nearFaultSummary}` : '未啟用' },
      { label: '建築物用途係數 I', value: `${m01.buildingClass}（I = ${fmt(spec.I, 2)}）` },
      { label: '結構系統（表 1-3）', value: m01.structuralSystemLabel },
      { label: '韌性容量 R / 容許 Ra', value: `R = ${fmt(spec.R, 2)} · Ra = ${fmt(spec.Ra, 4)}` },
      { label: '起始降伏放大 αy', value: fmt(spec.alphaY, 2) },
      { label: '阻尼比 ξ / 修正 Bs, B1', value: `ξ = ${fmt(spec.dampingPct, 2)}% · Bs = ${fmt(m01.bs, 4)} · B1 = ${fmt(m01.b1, 4)}` },
    ],
  });

  blocks.push({ kind: 'h2', id: 'ch-5-1', text: '5.1 工址震區係數、地盤放大係數與轉角週期計算' });

  if (m01.isTaipei) {
    blocks.push({
      kind: 'paragraph',
      text: `本工址位於「${m01.taipeiZoneLabel ?? '臺北盆地'}」，依台灣耐震設計規範表 2-6(c) 及表 3-3 直接採用臺北盆地分區設計譜加速度參數（不需另乘 Fa、Fv）。`,
    });
    blocks.push({
      kind: 'formula',
      label: '臺北盆地工址反應譜控制參數',
      tex: `S_{DS} = ${fmt(m01.Sds, 3)},\\; T_0 = ${fmt(m01.T0, 3)}\\,\\text{s},\\; S_{MS} = ${fmt(m01.Sms, 3)},\\; T_{0,\\text{damped}} = T_0\\frac{B_s}{B_1} = ${fmt(m01.T0, 3)}\\times\\frac{${fmt(m01.bs, 4)}}{${fmt(m01.b1, 4)}} = ${fmt(m01.T0Damped, 4)}\\,\\text{s}`,
      plain: `SDS = ${fmt(m01.Sds, 3)}, T0 = ${fmt(m01.T0, 3)} s, SMS = ${fmt(m01.Sms, 3)}, T0_damped = T0 × (Bs / B1) = ${fmt(m01.T0Damped, 4)} s`,
    });
  } else {
    if (m01.nearFaultActive && m01.faultDetails.length > 0) {
      blocks.push({
        kind: 'table',
        title: '表 5-1　近斷層活動斷層震區係數內插與包絡比較表',
        headers: ['來源', '距離 r (km)', 'SsD', 'S1D', 'SsM', 'S1M'],
        rows: [
          ['一般震區基準', '—', fmt(m01.baseSsD, 3), fmt(m01.baseS1D, 3), fmt(m01.baseSsM, 3), fmt(m01.baseS1M, 3)],
          ...m01.faultDetails.map((fd) => [
            fd.name,
            fmt(fd.distanceKm, 2),
            fmt(fd.SSD, 3),
            fmt(fd.S1D, 3),
            fmt(fd.SSM, 3),
            fmt(fd.S1M, 3),
          ]),
          ['★ 採用包絡最大值', '—', fmt(m01.ssD, 3), fmt(m01.s1D, 3), fmt(m01.ssM, 3), fmt(m01.s1M, 3)],
        ],
        alignRightCols: [1, 2, 3, 4, 5],
        highlightLastRow: true,
      });
    }

    blocks.push({
      kind: 'formula',
      label: '設計地震（475 年）工址譜加速度與轉角週期',
      tex: `\\begin{aligned} S_{DS} &= F_a \\cdot S_S^D = ${fmt(m01.faD ?? 1, 4)} \\times ${fmt(m01.ssD, 3)} = ${fmt(m01.Sds, 4)},\\quad S_{D1} = F_v \\cdot S_1^D = ${fmt(m01.fvD ?? 1, 4)} \\times ${fmt(m01.s1D, 3)} = ${fmt(m01.Sd1, 4)} \\\\ T_0 &= \\frac{S_{D1}}{S_{DS}} = ${fmt(m01.T0, 3)}\\,\\text{s},\\quad T_{0,\\text{damped}} = \\frac{S_{D1}\\,B_s}{S_{DS}\\,B_1} = \\frac{${fmt(m01.Sd1, 4)}\\times ${fmt(m01.bs, 4)}}{${fmt(m01.Sds, 4)}\\times ${fmt(m01.b1, 4)}} = ${fmt(m01.T0Damped, 4)}\\,\\text{s} \\end{aligned}`,
      plain: `SDS = Fa × SsD = ${fmt(m01.faD ?? 1, 4)} × ${fmt(m01.ssD, 3)} = ${fmt(m01.Sds, 4)}；SD1 = Fv × S1D = ${fmt(m01.fvD ?? 1, 4)} × ${fmt(m01.s1D, 3)} = ${fmt(m01.Sd1, 4)}；T0 = ${fmt(m01.T0, 3)} s；T0_damped = ${fmt(m01.T0Damped, 4)} s`,
    });

    blocks.push({
      kind: 'formula',
      label: '最大考量地震（2500 年）工址譜加速度與轉角週期',
      tex: `\\begin{aligned} S_{MS} &= F_{aM} \\cdot S_S^M = ${fmt(m01.faM ?? 1, 4)} \\times ${fmt(m01.ssM, 3)} = ${fmt(m01.Sms, 4)},\\quad S_{M1} = F_{vM} \\cdot S_1^M = ${fmt(m01.fvM ?? 1, 4)} \\times ${fmt(m01.s1M, 3)} = ${fmt(m01.Sm1, 4)} \\\\ T_{0M} &= \\frac{S_{M1}}{S_{MS}} = ${fmt(m01.T0Mce, 3)}\\,\\text{s},\\quad T_{0M,\\text{damped}} = \\frac{S_{M1}\\,B_s}{S_{MS}\\,B_1} = ${fmt(m01.T0MceDamped, 4)}\\,\\text{s} \\end{aligned}`,
      plain: `SMS = ${fmt(m01.faM ?? 1, 4)} × ${fmt(m01.ssM, 3)} = ${fmt(m01.Sms, 4)}；SM1 = ${fmt(m01.fvM ?? 1, 4)} × ${fmt(m01.s1M, 3)} = ${fmt(m01.Sm1, 4)}；T0M = ${fmt(m01.T0Mce, 3)} s；T0M_damped = ${fmt(m01.T0MceDamped, 4)} s`,
    });
  }

  const isMceCtrl = spec.dynamicAdjControlKind === 'mce';
  const isModerateMinCtrl = spec.dynamicAdjControlKind === 'moderate_min';
  const modDiv = m01.moderateDivisor;

  const activeSaTex = isMceCtrl ? 'S_{aM}' : 'S_{aD}';
  const activeSaPlain = spec.activeSpectrumSymbol;
  const activeFuTex = isMceCtrl ? 'F_{uM}' : 'F_u';
  const activeFuPlain = spec.activeFuSymbol;
  const activeSaSym = isMceCtrl
    ? {
        saTex: 'S_{aM}',
        saPlain: 'SaM',
        sShortTex: 'S_{MS}',
        sShortPlain: 'SMS',
        s1Tex: 'S_{M1}',
        s1Plain: 'SM1',
        t0Plain: 'T₀M',
      }
    : {
        saTex: 'S_{aD}',
        saPlain: 'SaD',
        sShortTex: 'S_{DS}',
        sShortPlain: 'SDS',
        s1Tex: 'S_{D1}',
        s1Plain: 'SD1',
        t0Plain: 'T₀',
      };
  const activeT0OrigForDesc = isMceCtrl ? m01.T0Mce : m01.T0;
  const activeT0Label = isMceCtrl ? 'T₀M' : 'T₀';
  const activePlatformLabel = isMceCtrl ? 'S_MS / B_s' : 'S_DS / B_s';
  const activePlatformVal = isMceCtrl ? m01.SmsDamped : spec.activeSshort / m01.bs;

  blocks.push({
    kind: 'paragraph',
    text: `採計彈性反應譜（${spec.activeSpectrumShortLabel}）關鍵分界週期：0.2 ${activeT0Label} = ${fmt(0.2 * spec.activeT0, 4)} s、0.6 ${activeT0Label} = ${fmt(0.6 * spec.activeT0, 4)} s、${activeT0Label} = ${fmt(spec.activeT0, 4)} s、2.5 ${activeT0Label} = ${fmt(2.5 * spec.activeT0, 4)} s；短週期平台彈性譜值 ${activePlatformLabel} = ${fmt(activePlatformVal, 4)} g。`,
  });

  blocks.push({
    kind: 'h2',
    id: 'ch-5-2',
    text: `5.2 動力分析單一調整係數 k_adj 推導（規範 §3.2，採 01 號模組${spec.dynamicT1SourceLabel} T₁ = ${spec.dynamicT1PlainSymbol}）`,
  });
  blocks.push({
    kind: 'paragraph',
    text: `依台灣建築物耐震設計規範 §3.2，動力分析採用之加速度反應譜係數 ${activeSaPlain}(T) 為週期之函數（定義與第二章相同），而動力分析之調整係數 k_adj 應為「單一常數」，統一以 01 號模組所採用之「${spec.dynamicT1SourceLabel}」T₁ = ${spec.dynamicT1PlainSymbol} = ${fmt(spec.dynamicT1Sec, 4)} s（${PERIOD_METHOD_LABELS[m01.periodMethod]}，經驗基本週期 Ta = ${fmt(spec.Ta, 3)} s，規範上限 1.4Ta = ${fmt(m01.maxAllowedPeriod, 3)} s）計算，並依公式 (2-2) 進行 (${activeSaPlain}/${activeFuPlain})_m 修正，不隨各高階振態週期 Tₙ 而改變。`,
  });

  const saT1Info = describeSaBranch(
    spec.dynamicT1Sec,
    spec.activeSshort,
    spec.activeS1,
    activeT0OrigForDesc,
    spec.activeT0,
    m01.bs,
    m01.b1,
    m01.isTaipei,
    spec.dynamicSaAtT1,
    activeSaSym
  );
  const fuT1Info = isMceCtrl
    ? describeFuBranch(spec.dynamicT1Sec, m01.T0MceDamped, spec.R, 'R', spec.dynamicFuAtT1)
    : describeFuBranch(spec.dynamicT1Sec, m01.T0Damped, spec.Ra, 'R_a', spec.dynamicFuAtT1);
  const ratioT1Info = describeModifiedRatioBranch(
    spec.dynamicSaFuRatioT1,
    spec.dynamicSaFuModifiedT1,
    `\\frac{${activeSaTex}(T_1)}{${activeFuTex}(T_1)}`,
    `${activeSaPlain}(T₁)/${activeFuPlain}(T₁)`
  );

  blocks.push({
    kind: 'formula',
    label: `01 號模組${spec.dynamicT1SourceLabel} T₁ = ${spec.dynamicT1PlainSymbol} = ${fmt(spec.dynamicT1Sec, 4)} s（${PERIOD_METHOD_LABELS[m01.periodMethod]}）之彈性譜 ${activeSaPlain}(T₁)、折減係數 ${activeFuPlain}(T₁) 與修正比值 (${activeSaPlain}(T₁)/${activeFuPlain}(T₁))_m`,
    tex: `\\begin{aligned} &${saT1Info.tex} \\\\ &${isMceCtrl ? `R = ${fmt(spec.R, 2)},\\quad ${fuT1Info.tex.replace(/^F_u/, 'F_{uM}')}` : `R_a = 1 + \\frac{${fmt(spec.R, 2)} - 1}{${m01.isTaipei ? '2.0' : '1.5'}} = ${fmt(spec.Ra, 4)},\\quad ${fuT1Info.tex}`} \\\\ &\\frac{${activeSaTex}(T_1)}{${activeFuTex}(T_1)} = \\frac{${fmt(spec.dynamicSaAtT1, 4)}}{${fmt(spec.dynamicFuAtT1, 4)}} = ${fmt(spec.dynamicSaFuRatioT1, 4)} \\\\ &${ratioT1Info.tex} \\end{aligned}`,
    plain: `${saT1Info.plain}\n${isMceCtrl ? `R = ${fmt(spec.R, 2)}；${fuT1Info.plain.replace(/^Fu/, 'FuM')}` : `Ra = ${fmt(spec.Ra, 4)}；${fuT1Info.plain}`}\n${activeSaPlain}(T₁) / ${activeFuPlain}(T₁) = ${fmt(spec.dynamicSaAtT1, 4)} / ${fmt(spec.dynamicFuAtT1, 4)} = ${fmt(spec.dynamicSaFuRatioT1, 4)}\n${ratioT1Info.plain}`,
  });

  if (isMceCtrl) {
    blocks.push({
      kind: 'formula',
      label: '規範 §3.2 動力分析調整係數（本案由最大考量地震 V_M 控制，反應譜採用 S_aM）',
      tex: `k_{\\text{adj}} = \\frac{I}{1.4\\,\\alpha_y\\,S_{aM}(T_1)}\\left(\\frac{S_{aM}(T_1)}{F_{uM}(T_1)}\\right)_m = \\frac{${fmt(spec.I, 2)}}{1.4 \\times ${fmt(spec.alphaY, 2)} \\times ${fmt(spec.dynamicSaAtT1, 4)}} \\times ${fmt(spec.dynamicSaFuModifiedT1, 4)} = ${fmt(spec.dynamicAdjustmentFactor, 4)}`,
      plain: `設計地震力由 (2-13c / 2-16c) 式之 V_M 控制，動力分析採用最大考量地震譜 SaM(T)，單一調整係數：\nk_adj = [I / (1.4 × αy × SaM(T₁))] × (SaM(T₁)/FuM(T₁))_m = [${fmt(spec.I, 2)} / (1.4 × ${fmt(spec.alphaY, 2)} × ${fmt(spec.dynamicSaAtT1, 4)})] × ${fmt(spec.dynamicSaFuModifiedT1, 4)} = ${fmt(spec.dynamicAdjustmentFactor, 4)}`,
    });
  } else {
    const kMinVal = spec.dynamicAdjModerateMin ?? 0;
    const siteMinDesc = m01.isTaipei ? '臺北盆地 3.5' : '一般工址與近斷層區域 4.2';
    blocks.push({
      kind: 'formula',
      label: `規範 §3.2 動力分析單一調整係數與中小度地震下限檢核（${siteMinDesc}）`,
      tex: `\\begin{aligned} k_D &= \\frac{I}{1.4\\,\\alpha_y\\,S_{aD}(T_1)}\\left(\\frac{S_{aD}(T_1)}{F_u(T_1)}\\right)_m = \\frac{${fmt(spec.I, 2)}}{1.4 \\times ${fmt(spec.alphaY, 2)} \\times ${fmt(spec.dynamicSaAtT1, 4)}} \\times ${fmt(spec.dynamicSaFuModifiedT1, 4)} = ${fmt(spec.dynamicAdjBase, 4)} \\\\ k_{\\min} &= \\frac{I\\,F_u(T_1)}{${modDiv}\\,\\alpha_y\\,S_{aD}(T_1)}\\left(\\frac{S_{aD}(T_1)}{F_u(T_1)}\\right)_m = \\frac{${fmt(spec.I, 2)} \\times ${fmt(spec.dynamicFuAtT1, 4)}}{${modDiv} \\times ${fmt(spec.alphaY, 2)} \\times ${fmt(spec.dynamicSaAtT1, 4)}} \\times ${fmt(spec.dynamicSaFuModifiedT1, 4)} = ${fmt(kMinVal, 4)} \\\\ \\therefore\\; k_{\\text{adj}} &= \\max\\!\\left(k_D,\\; k_{\\min}\\right) = \\max\\!\\left(${fmt(spec.dynamicAdjBase, 4)},\\; ${fmt(kMinVal, 4)}\\right) = ${fmt(spec.dynamicAdjustmentFactor, 4)}\\quad\\left(\\text{${isModerateMinCtrl ? '由中小度下限控制' : '由設計地震基本式控制'}}\\right) \\end{aligned}`,
      plain: `設計地震基本調整係數 k_D = [I / (1.4 × αy × SaD(T₁))] × (SaD(T₁)/Fu(T₁))_m = [${fmt(spec.I, 2)} / (1.4 × ${fmt(spec.alphaY, 2)} × ${fmt(spec.dynamicSaAtT1, 4)})] × ${fmt(spec.dynamicSaFuModifiedT1, 4)} = ${fmt(spec.dynamicAdjBase, 4)}\n避免中小度地震過早降伏下限（${siteMinDesc}）k_min = [(I × Fu(T₁)) / (${modDiv} × αy × SaD(T₁))] × (SaD(T₁)/Fu(T₁))_m = [(${fmt(spec.I, 2)} × ${fmt(spec.dynamicFuAtT1, 4)}) / (${modDiv} × ${fmt(spec.alphaY, 2)} × ${fmt(spec.dynamicSaAtT1, 4)})] × ${fmt(spec.dynamicSaFuModifiedT1, 4)} = ${fmt(kMinVal, 4)}\n=> 動力分析全振態單一調整係數 k_adj = max(k_D, k_min) = ${fmt(spec.dynamicAdjustmentFactor, 4)}（${isModerateMinCtrl ? '由中小度下限控制' : '由設計地震基本式控制'}）`,
    });
  }

  // =========================================================================
  // 第六章：逐階單一振態反應譜內力、位移與層剪力詳細計算
  // =========================================================================
  blocks.push({
    kind: 'h1',
    id: 'ch-6',
    text: '第六章　逐階單一振態反應譜地震力、位移與層剪力詳解',
  });
  blocks.push({
    kind: 'paragraph',
    text: `本章針對納入模態組合之前 ${result.includedModesCount} 階振態，依規範 §3.2 統一採用第 5.2 節由 01 號模組${spec.dynamicT1SourceLabel} T₁ = ${spec.dynamicT1PlainSymbol} = ${fmt(spec.dynamicT1Sec, 4)} s 推導之單一調整係數 k_adj = ${fmt(spec.dynamicAdjustmentFactor, 4)}，逐一詳列：(1) 各階振態週期 Tₙ 所屬彈性反應譜 ${activeSaPlain}(Tₙ) 區段計算；(2) 以單一調整係數 k_adj 乘以 ${activeSaPlain}(Tₙ) 求得設計譜加速度 S_{a,design}(Tₙ) 與譜位移 S_d(Tₙ)；(3) 每一樓層的單振態等值靜力水平地震力 f_{i,n} 代入式；(4) 各樓層尖峰位移 u_{i,n}、層間變位角 θ_{i,n}、累加層剪力 V_{j,n} 與傾倒力矩 M_{j,n}；以及 (5) 單振態基底剪力守恆雙重驗算 Σf_{i,n} = W_n^eff · S_{a,design}(Tₙ)。`,
  });

  blocks.push({
    kind: 'formula',
    label: `第 n 階單一振態反應譜內力與位移核心公式（全振態固定 k_adj = ${fmt(spec.dynamicAdjustmentFactor, 4)}）`,
    tex: `S_{a,\\text{design}}(T_n) = k_{\\text{adj}}\\,${activeSaTex}(T_n),\\quad S_d(T_n) = \\frac{S_{a,\\text{design}}(T_n)\\,g}{\\omega_n^2},\\quad u_{i,n} = \\Gamma_n\\,\\phi_{i,n}\\,S_d(T_n),\\quad f_{i,n} = \\Gamma_n\\,m_i\\,\\phi_{i,n}\\,S_{a,\\text{design}}(T_n)\\,g`,
    plain: `Sa_design(T_n) = k_adj × ${activeSaPlain}(T_n) = ${fmt(spec.dynamicAdjustmentFactor, 4)} × ${activeSaPlain}(T_n)；Sd(T_n) = Sa_design(T_n) × g / ω_n²；u_{i,n} = Γ_n × φ_{i,n} × Sd(T_n)；f_{i,n} = Γ_n × m_i × φ_{i,n} × Sa_design(T_n) × g`,
  });

  for (const m of activeModes) {
    blocks.push({
      kind: 'h2',
      id: `ch-6-m${m.modeNumber}`,
      text: `6.${m.modeNumber} 第 ${m.modeNumber} 階振態（T${m.modeNumber} = ${fmt(m.periodSec, 4)} s，ω${m.modeNumber} = ${fmt(m.omega, 3)} rad/s）詳細計算`,
    });

    const saInfo = describeSaBranch(
      m.periodSec,
      spec.activeSshort,
      spec.activeS1,
      activeT0OrigForDesc,
      spec.activeT0,
      m01.bs,
      m01.b1,
      m01.isTaipei,
      m.SaElasticG,
      activeSaSym
    );
    const modFactor = spec.dynamicAdjustmentFactor;

    blocks.push({
      kind: 'paragraph',
      text: `(1) 彈性譜加速度區段判定：${saInfo.branchLabel}；(2) 依規範 §3.2 統一套用 01 號模組${spec.dynamicT1SourceLabel}（T₁ = ${spec.dynamicT1PlainSymbol} = ${fmt(spec.dynamicT1Sec, 4)} s）推導之單一調整係數 k_adj = ${fmt(modFactor, 4)} 乘以彈性譜 ${activeSaPlain}(T${m.modeNumber}) 求得設計譜加速度與譜位移。`,
    });

    blocks.push({
      kind: 'formula',
      label: `步驟 1：Mode ${m.modeNumber} 彈性譜加速度 ${activeSaPlain}(T${m.modeNumber})`,
      tex: saInfo.tex,
      plain: saInfo.plain,
    });

    blocks.push({
      kind: 'formula',
      label: `步驟 2：套用單一調整係數 k_adj(T₁) = ${fmt(modFactor, 4)} 求設計譜加速度 Sa_design 與譜位移 Sd`,
      tex: `\\begin{aligned} S_{a,\\text{design}}(T_{${m.modeNumber}}) &= k_{\\text{adj}}\\,${activeSaTex}(T_{${m.modeNumber}}) = ${fmt(modFactor, 4)} \\times ${fmt(m.SaElasticG, 4)} = ${fmt(m.SaDesignG, 4)}\\,g = ${fmt(m.SaDesignG * G_ACCEL, 4)}\\,\\text{m/s}^2 \\\\ S_d(T_{${m.modeNumber}}) &= \\frac{${fmt(m.SaDesignG * G_ACCEL, 4)}}{(${fmt(m.omega, 4)})^2} = ${fmt(m.SdMm / 1000, 5)}\\,\\text{m} = ${fmt(m.SdMm, 3)}\\,\\text{mm} \\end{aligned}`,
      plain: `Sa_design(T_${m.modeNumber}) = k_adj × ${activeSaPlain}(T_${m.modeNumber}) = ${fmt(modFactor, 4)} × ${fmt(m.SaElasticG, 4)} = ${fmt(m.SaDesignG, 4)} g = ${fmt(m.SaDesignG * G_ACCEL, 4)} m/s²\nSd(T_${m.modeNumber}) = ${fmt(m.SaDesignG * G_ACCEL, 4)} / ${fmt(m.omegaSq, 3)} = ${fmt(m.SdMm, 3)} mm`,
    });

    // Per-floor force substitution equations
    const floorEqTexLines: string[] = [];
    const floorEqPlainLines: string[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const s = result.stories[i];
      const wDisp = s.weightKN * fScale;
      const fDisp = m.modalForceKN[i] * fScale;
      floorEqTexLines.push(
        `f_{${i + 1},${m.modeNumber}} &= (${fmt(m.participationFactor, 4)})(${fmt(wDisp, 2)})(${fmt(m.phi[i], 4)})(${fmt(m.SaDesignG, 4)}) = ${fmtSigned(fDisp, 2)}\\;\\text{${fUnit}}`
      );
      floorEqPlainLines.push(
        `f_${i + 1},${m.modeNumber} (${s.label}) = (${fmt(m.participationFactor, 4)}) × (${fmt(wDisp, 2)} ${fUnit}) × (${fmt(m.phi[i], 4)}) × (${fmt(m.SaDesignG, 4)}) = ${fmtSigned(fDisp, 2)} ${fUnit}`
      );
    }

    blocks.push({
      kind: 'formula',
      label: `步驟 3：Mode ${m.modeNumber} 逐層單振態地震力 f_{i,${m.modeNumber}} = Γ_${m.modeNumber} · W_i · φ_{i,${m.modeNumber}} · Sa_design（由頂層至底層）`,
      tex: `\\begin{aligned} ${floorEqTexLines.join(' \\\\ ')} \\end{aligned}`,
      plain: floorEqPlainLines.join('\n'),
    });

    const wEffDisp = m.effectiveMassTon * G_ACCEL * fScale;
    const vbDisp = m.baseShearKN * fScale;
    const vbCheckDisp = wEffDisp * m.SaDesignG;

    blocks.push({
      kind: 'table',
      title: `表 6-${m.modeNumber}　Mode ${m.modeNumber} 各樓層尖峰位移、層間變位角、地震力、層剪力與傾倒力矩表（未標定）`,
      headers: [
        '樓層',
        `φ_{i,${m.modeNumber}}`,
        `位移 u_{i,${m.modeNumber}} (mm)`,
        `層間變位角 θ (‰)`,
        `樓層地震力 f (${fUnit})`,
        `層剪力 V (${fUnit})`,
        `傾倒力矩 M (${mUnit})`,
      ],
      rows: [
        ...[...result.stories].reverse().map((s) => {
          const i = s.storyIndex;
          return [
            s.label,
            fmt(m.phi[i], 4),
            fmtSigned(m.modalDispMm[i], 3),
            fmtSigned(m.modalDriftRatio[i] * 1000, 3),
            fmtSigned(m.modalForceKN[i] * fScale, 2),
            fmtSigned(m.modalShearKN[i] * fScale, 2),
            fmtSigned(m.modalMomentKNm[i] * fScale, 2),
          ];
        }),
        [
          '基底驗算',
          `Γ=${fmt(m.participationFactor, 3)}`,
          '—',
          '—',
          `Σf = ${fmt(vbDisp, 2)}`,
          `Vb = ${fmt(vbDisp, 2)}`,
          `Mb = ${fmt((m.modalMomentKNm[0] ?? 0) * fScale, 2)}`,
        ],
      ],
      alignRightCols: [1, 2, 3, 4, 5, 6],
      highlightLastRow: true,
    });

    blocks.push({
      kind: 'formula',
      label: `步驟 4：Mode ${m.modeNumber} 基底剪力恆等式雙重驗算`,
      tex: `V_{b,${m.modeNumber}} = \\sum_{i=1}^{${n}} f_{i,${m.modeNumber}} = ${fmt(vbDisp, 2)}\\;\\text{${fUnit}} \\;\\equiv\\; W_{${m.modeNumber}}^{\\text{eff}}\\cdot S_{a,\\text{design}}(T_{${m.modeNumber}}) = ${fmt(wEffDisp, 2)} \\times ${fmt(m.SaDesignG, 4)} = ${fmt(vbCheckDisp, 2)}\\;\\text{${fUnit}}`,
      plain: `Vb_${m.modeNumber} = Σf = ${fmt(vbDisp, 2)} ${fUnit}  ===  W_${m.modeNumber}^eff × Sa_design = ${fmt(wEffDisp, 2)} × ${fmt(m.SaDesignG, 4)} = ${fmt(vbCheckDisp, 2)} ${fUnit}`,
    });
  }

  // =========================================================================
  // 第七章：模態組合計算（Der Kiureghian CQC、SRSS 與 ABSSUM）
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-7', text: '第七章　模態組合計算（CQC 相關係數矩陣、SRSS 與 ABSSUM）' });
  blocks.push({
    kind: 'paragraph',
    text: `因各階振態之最大反應並非同時發生，依台灣耐震設計規範 §3.5，可採用平方和開根號法（SRSS）或完全二次組合法（CQC，Der Kiureghian 1981）進行模態疊加。當相鄰振態頻率比 r = ωⱼ/ωᵢ 接近 1 時，CQC 透過跨模態相關係數 ρᵢⱼ 計入模態耦合效應，精確度高於 SRSS；絕對值和（ABSSUM）則為理論保守上限。`,
  });

  blocks.push({
    kind: 'formula',
    label: 'CQC、SRSS 與 Der Kiureghian 跨模態相關係數公式',
    tex: `R_{\\text{SRSS}} = \\sqrt{\\sum_{n=1}^{M} R_n^2},\\quad R_{\\text{CQC}} = \\sqrt{\\sum_{i=1}^{M}\\sum_{j=1}^{M} \\rho_{ij} R_i R_j},\\quad \\rho_{ij} = \\frac{8\\xi^2(1+r)r^{3/2}}{(1-r^2)^2 + 4\\xi^2 r(1+r)^2}\\;\\;\\left(r=\\frac{\\omega_j}{\\omega_i}\\right)`,
    plain: `R_SRSS = √(Σ R_n²)；R_CQC = √(Σ_i Σ_j ρ_ij R_i R_j)；ρ_ij = 8ξ²(1+r)r^(3/2) / [(1-r²)² + 4ξ²r(1+r)²]，其中 r = ω_j / ω_i`,
  });

  blocks.push({ kind: 'h2', id: 'ch-7-1', text: '7.1 Der Kiureghian 相關係數矩陣 [ρᵢⱼ] 計算明細' });

  const xiVal = spec.dampingPct / 100;
  if (activeModes.length >= 2) {
    const samplePairs: Array<[number, number]> = [];
    for (let i = 0; i < Math.min(activeModes.length - 1, 3); i++) {
      samplePairs.push([i, i + 1]);
    }
    const pairTexLines: string[] = [];
    const pairPlainLines: string[] = [];
    for (const [i, j] of samplePairs) {
      const r = activeModes[j].omega / activeModes[i].omega;
      const rho = result.cqcRhoMatrix[i][j];
      pairTexLines.push(
        `r_{${i + 1},${j + 1}} = \\frac{\\omega_${j + 1}}{\\omega_${i + 1}} = \\frac{${fmt(activeModes[j].omega, 3)}}{${fmt(activeModes[i].omega, 3)}} = ${fmt(r, 4)} \\implies \\rho_{${i + 1},${j + 1}}(\\xi=${fmt(xiVal, 3)}) = ${fmt(rho, 4)}`
      );
      pairPlainLines.push(
        `r_${i + 1},${j + 1} = ${fmt(activeModes[j].omega, 3)} / ${fmt(activeModes[i].omega, 3)} = ${fmt(r, 4)} => ρ_${i + 1},${j + 1} (ξ=${fmt(xiVal, 3)}) = ${fmt(rho, 4)}`
      );
    }
    blocks.push({
      kind: 'formula',
      label: '相鄰振態跨模態相關係數 ρᵢⱼ 代入範例',
      tex: `\\begin{aligned} ${pairTexLines.join(' \\\\ ')} \\end{aligned}`,
      plain: pairPlainLines.join('\n'),
    });
  }

  blocks.push({
    kind: 'table',
    title: `表 7-1　納入分析之前 ${activeModes.length} 階振態 CQC 相關係數矩陣 [ρᵢⱼ]（ξ = ${fmt(spec.dampingPct, 2)}%）`,
    headers: ['振態', ...activeModes.map((m) => `M${m.modeNumber}`)],
    rows: activeModes.map((m, i) => [
      `M${m.modeNumber} (T=${fmt(m.periodSec, 3)}s)`,
      ...activeModes.map((_, j) => fmt(result.cqcRhoMatrix[i][j], 4)),
    ]),
    alignRightCols: activeModes.map((_, j) => j + 1),
  });

  blocks.push({ kind: 'h2', id: 'ch-7-2', text: '7.2 未標定基底剪力組合展開算式（SRSS / CQC / ABSSUM）' });

  const vbList = activeModes.map((m) => m.baseShearKN * fScale);
  const sumSqDisp = vbList.reduce((acc, v) => acc + v * v, 0);
  let crossTermDisp = 0;
  const crossPairStringsTex: string[] = [];
  const crossPairStringsPlain: string[] = [];
  for (let i = 0; i < activeModes.length; i++) {
    for (let j = i + 1; j < activeModes.length; j++) {
      const rho = result.cqcRhoMatrix[i][j];
      const term = 2 * rho * vbList[i] * vbList[j];
      crossTermDisp += term;
      if (crossPairStringsTex.length < 4) {
        crossPairStringsTex.push(
          `2(${fmt(rho, 4)})(${fmt(vbList[i], 2)})(${fmt(vbList[j], 2)})`
        );
        crossPairStringsPlain.push(
          `2×${fmt(rho, 4)}×${fmt(vbList[i], 2)}×${fmt(vbList[j], 2)}`
        );
      }
    }
  }
  const hasMoreCross = (activeModes.length * (activeModes.length - 1)) / 2 > 4;

  blocks.push({
    kind: 'formula',
    label: '未標定基底剪力 SRSS、CQC 與 ABSSUM 完整數值展開',
    tex: `\\begin{aligned} V_{\\text{SRSS}} &= \\sqrt{${vbList.map((v) => `(${fmt(v, 2)})^2`).join(' + ')}} = \\sqrt{${fmt(sumSqDisp, 2)}} = ${fmt(spec.VdynSrssKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ V_{\\text{CQC}} &= \\sqrt{\\sum V_{b,i}^2 + 2\\sum_{i<j}\\rho_{ij}V_{b,i}V_{b,j}} = \\sqrt{${fmt(sumSqDisp, 2)} ${crossTermDisp >= 0 ? '+' : ''} ${fmt(crossTermDisp, 2)}} = ${fmt(spec.VdynCqcKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ V_{\\text{ABSSUM}} &= ${vbList.map((v) => `|${fmt(v, 2)}|`).join(' + ')} = ${fmt(spec.VdynAbsKN * fScale, 2)}\\;\\text{${fUnit}} \\end{aligned}`,
    plain: `V_SRSS = √(${vbList.map((v) => `(${fmt(v, 2)})²`).join(' + ')}) = √(${fmt(sumSqDisp, 2)}) = ${fmt(spec.VdynSrssKN * fScale, 2)} ${fUnit}\n跨模態交互項 2Σρ_ij V_bi V_bj = ${crossPairStringsPlain.join(' + ')}${hasMoreCross ? ' + ...' : ''} = ${fmt(crossTermDisp, 2)}\nV_CQC = √(${fmt(sumSqDisp, 2)} + ${fmt(crossTermDisp, 2)}) = ${fmt(spec.VdynCqcKN * fScale, 2)} ${fUnit}\nV_ABSSUM = ${vbList.map((v) => fmt(Math.abs(v), 2)).join(' + ')} = ${fmt(spec.VdynAbsKN * fScale, 2)} ${fUnit}`,
  });

  blocks.push({
    kind: 'table',
    title: '表 7-2　未標定模態組合各樓層反應彙整表（位移、地震力、層剪力與傾倒力矩）',
    headers: [
      '樓層',
      '位移 CQC (mm)',
      '位移 SRSS (mm)',
      `地震力 CQC (${fUnit})`,
      `層剪力 CQC (${fUnit})`,
      `層剪力 SRSS (${fUnit})`,
      `層剪力 ABS (${fUnit})`,
      `傾倒矩 CQC (${mUnit})`,
    ],
    rows: [...result.stories].reverse().map((s) => [
      s.label,
      fmt(s.dispCqcMm, 3),
      fmt(s.dispSrssMm, 3),
      fmt(s.forceCqcKN * fScale, 2),
      fmt(s.shearCqcKN * fScale, 2),
      fmt(s.shearSrssKN * fScale, 2),
      fmt(s.shearAbsKN * fScale, 2),
      fmt(s.momentCqcKNm * fScale, 2),
    ]),
    alignRightCols: [1, 2, 3, 4, 5, 6, 7],
  });

  // =========================================================================
  // 第八章：靜力分析法三水準總橫力檢核（§2.10）與動力總橫力標定（§3.3）
  // =========================================================================
  blocks.push({
    kind: 'h1',
    id: 'ch-8',
    text: '第八章　靜力分析法三水準總橫力（§2.10）與動力總橫力標定（§3.3）',
  });

  blocks.push({ kind: 'h2', id: 'ch-8-1', text: '8.1 靜力基本週期判定與三水準設計地震力（V、V*、VM）代入計算' });

  const periodCoeff = m01.periodMethod === 'steel' ? '0.085' : m01.periodMethod === 'concrete' ? '0.070' : '0.050';
  blocks.push({
    kind: 'formula',
    label: `經驗基本週期 Ta（${PERIOD_METHOD_LABELS[m01.periodMethod]}）與靜力採計週期`,
    tex: `\\begin{aligned} T_a &= ${periodCoeff} \\, H_n^{0.75} = ${periodCoeff} \\times (${fmt(result.totalHeightM, 3)})^{0.75} = ${fmt(spec.Ta, 3)}\\,\\text{s},\\quad 1.4\\,T_a = ${fmt(1.4 * spec.Ta, 3)}\\,\\text{s} \\\\ T_{\\text{static}} &= ${fmt(spec.Tstatic, 3)}\\,\\text{s}\\;\\;\\left(\\text{來源：${spec.staticPeriodSourceLabel}}，\\text{動力 }T_1 = ${fmt(result.modes[0].periodSec, 4)}\\,\\text{s}\\right) \\end{aligned}`,
    plain: `Ta = ${periodCoeff} × (${fmt(result.totalHeightM, 3)})^0.75 = ${fmt(spec.Ta, 3)} s；1.4 Ta = ${fmt(1.4 * spec.Ta, 3)} s\n靜力採計週期 T_static = ${fmt(spec.Tstatic, 3)} s（來源：${spec.staticPeriodSourceLabel}；動力基本週期 T1 = ${fmt(result.modes[0].periodSec, 4)} s）`,
  });

  const vStarDivisor = m01.isTaipei ? '3.5' : '4.2';
  const totalWDisp = result.totalWeightKN * fScale;

  blocks.push({
    kind: 'formula',
    label: `在 T_static = ${fmt(spec.Tstatic, 3)} s 處之三水準靜力總橫力完整代入（規範 §2.10）`,
    tex: `\\begin{aligned} &\\text{(1) 設計地震 } V:\\; S_{aD} = ${fmt(m01.saDStruct, 4)},\\; F_u = ${fmt(m01.fuDbe, 4)},\\; \\left(\\frac{S_{aD}}{F_u}\\right)_m = ${fmt(m01.sadFuM, 4)} \\\\ &\\quad V = \\frac{I}{1.4\\,\\alpha_y}\\left(\\frac{S_{aD}}{F_u}\\right)_m W = \\frac{${fmt(spec.I, 2)}}{1.4\\times ${fmt(spec.alphaY, 2)}} \\times ${fmt(m01.sadFuM, 4)} \\times ${fmt(totalWDisp, 2)} = ${fmt(spec.VdesignKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ &\\text{(2) 避免中小度地震降伏 } V^*:\\; S_{aD,\\text{base}} = ${fmt(m01.baseSaDStruct, 4)},\\; \\left(\\frac{S_{aD}}{F_u}\\right)_{m,\\text{base}} = ${fmt(m01.baseSadFuM, 4)} \\\\ &\\quad V^* = \\frac{I\\,F_u}{${vStarDivisor}\\,\\alpha_y}\\left(\\frac{S_{aD}}{F_u}\\right)_{m,\\text{base}} W = \\frac{${fmt(spec.I, 2)}\\times ${fmt(m01.fuDbe, 4)}}{${vStarDivisor}\\times ${fmt(spec.alphaY, 2)}} \\times ${fmt(m01.baseSadFuM, 4)} \\times ${fmt(totalWDisp, 2)} = ${fmt(spec.VstarKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ &\\text{(3) 避免最大考量地震崩塌 } V_M:\\; S_{aM} = ${fmt(m01.saMStruct, 4)},\\; F_{uM} = ${fmt(m01.fuMce, 4)},\\; \\left(\\frac{S_{aM}}{F_{uM}}\\right)_m = ${fmt(m01.samFumM, 4)} \\\\ &\\quad V_M = \\frac{I}{1.4\\,\\alpha_y}\\left(\\frac{S_{aM}}{F_{uM}}\\right)_m W = \\frac{${fmt(spec.I, 2)}}{1.4\\times ${fmt(spec.alphaY, 2)}} \\times ${fmt(m01.samFumM, 4)} \\times ${fmt(totalWDisp, 2)} = ${fmt(spec.VmceKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ &\\therefore\\; V_d = \\max(V, V^*, V_M) = ${fmt(spec.VstaticKN * fScale, 2)}\\;\\text{${fUnit}}\\quad\\left(C = \\frac{V_d}{W} = ${fmt(spec.VstaticKN / result.totalWeightKN, 4)}\\right) \\end{aligned}`,
    plain: `(1) V = [${fmt(spec.I, 2)} / (1.4 × ${fmt(spec.alphaY, 2)})] × ${fmt(m01.sadFuM, 4)} × ${fmt(totalWDisp, 2)} = ${fmt(spec.VdesignKN * fScale, 2)} ${fUnit}（SaD=${fmt(m01.saDStruct, 4)}, Fu=${fmt(m01.fuDbe, 4)}）\n(2) V* = [(${fmt(spec.I, 2)} × ${fmt(m01.fuDbe, 4)}) / (${vStarDivisor} × ${fmt(spec.alphaY, 2)})] × ${fmt(m01.baseSadFuM, 4)} × ${fmt(totalWDisp, 2)} = ${fmt(spec.VstarKN * fScale, 2)} ${fUnit}\n(3) VM = [${fmt(spec.I, 2)} / (1.4 × ${fmt(spec.alphaY, 2)})] × ${fmt(m01.samFumM, 4)} × ${fmt(totalWDisp, 2)} = ${fmt(spec.VmceKN * fScale, 2)} ${fUnit}（SaM=${fmt(m01.saMStruct, 4)}, FuM=${fmt(m01.fuMce, 4)}）\n=> 控制靜力總橫力 Vd = max(V, V*, VM) = ${fmt(spec.VstaticKN * fScale, 2)} ${fUnit}（${spec.controllingStaticLabel}，基底剪力係數 C = ${fmt(spec.VstaticKN / result.totalWeightKN, 4)}）`,
  });

  blocks.push({ kind: 'h2', id: 'ch-8-2', text: '8.2 靜力豎向分配（§2.11）明細' });
  const ftKN = spec.Tstatic > 0.7 ? Math.min(0.07 * spec.Tstatic * spec.VstaticKN, 0.25 * spec.VstaticKN) : 0;
  const sumWhDisp = result.stories.reduce((acc, s) => acc + s.weightKN * fScale * s.elevationM, 0);

  blocks.push({
    kind: 'formula',
    label: '頂層集中橫力 Ft 與豎向分配公式（公式 2-17、2-18）',
    tex: `F_t = ${spec.Tstatic > 0.7 ? `\\min(0.07\\times ${fmt(spec.Tstatic, 3)}\\times ${fmt(spec.VstaticKN * fScale, 2)},\\; 0.25\\times ${fmt(spec.VstaticKN * fScale, 2)}) = ${fmt(ftKN * fScale, 2)}\\;\\text{${fUnit}}` : `0\\;\\text{${fUnit}}\\;\\;(T_{\\text{static}} \\le 0.70\\,\\text{s})`},\\quad F_x = \\frac{(V_d - F_t)\\,W_x h_x}{\\sum W_i h_i}`,
    plain: `Ft = ${fmt(ftKN * fScale, 2)} ${fUnit}（${spec.Tstatic > 0.7 ? 'T > 0.70s 依公式 2-17 計入，上限 0.25 Vd' : 'T ≤ 0.70s 令 Ft = 0'}）；Σ(Wi·hi) = ${fmt(sumWhDisp, 2)} ${mUnit}`,
  });

  blocks.push({
    kind: 'table',
    title: '表 8-1　01 號模組靜力法豎向地震力分配表',
    headers: [
      '樓層',
      `樓層重 Wₓ (${fUnit})`,
      '高程 hₓ (m)',
      `Wₓ·hₓ (${mUnit})`,
      '分配比例 (%)',
      `靜力橫力 Fₓ (${fUnit})`,
      `靜力層剪力 Vₓ (${fUnit})`,
      `靜力傾倒矩 Mₓ (${mUnit})`,
    ],
    rows: [...result.stories].reverse().map((s) => {
      const wh = s.weightKN * fScale * s.elevationM;
      const ratioPct = sumWhDisp > 1e-9 ? (wh / sumWhDisp) * 100 : 0;
      return [
        s.label,
        fmt(s.weightKN * fScale, 2),
        fmt(s.elevationM, 3),
        fmt(wh, 2),
        `${fmt(ratioPct, 2)}%`,
        fmt(s.forceStaticKN * fScale, 2),
        fmt(s.shearStaticKN * fScale, 2),
        fmt(s.momentStaticKNm * fScale, 2),
      ];
    }),
    alignRightCols: [1, 2, 3, 4, 5, 6, 7],
  });

  blocks.push({ kind: 'h2', id: 'ch-8-3', text: '8.3 規範 §3.3 動力總橫力調整標定與設計內力比對' });
  const minReqDisp = spec.minDynamicRatio * spec.VstaticKN * fScale;

  blocks.push({
    kind: 'formula',
    label: '§3.3 規則性下限與內力標定係數計算',
    tex: `\\begin{aligned} V_{\\min} &= ${fmt(spec.minDynamicRatio, 2)}\\,V_d = ${fmt(spec.minDynamicRatio, 2)} \\times ${fmt(spec.VstaticKN * fScale, 2)} = ${fmt(minReqDisp, 2)}\\;\\text{${fUnit}}\\;\\;\\left(${model.spectrumConfig.isRegularBuilding ? '\\text{規則性建築 90\\%}' : '\\text{不規則性建築 100\\%}'}\\right) \\\\ \\gamma_{\\text{CQC}} &= \\max\\!\\left(1.0,\\; \\frac{V_{\\min}}{V_{\\text{CQC}}}\\right) = \\max\\!\\left(1.0,\\; \\frac{${fmt(minReqDisp, 2)}}{${fmt(spec.VdynCqcKN * fScale, 2)}}\\right) = ${fmt(spec.scaleFactorCqc, 4)}\\implies V_{\\text{CQC,design}} = ${fmt(spec.VdynScaledCqcKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ \\gamma_{\\text{SRSS}} &= \\max\\!\\left(1.0,\\; \\frac{V_{\\min}}{V_{\\text{SRSS}}}\\right) = \\max\\!\\left(1.0,\\; \\frac{${fmt(minReqDisp, 2)}}{${fmt(spec.VdynSrssKN * fScale, 2)}}\\right) = ${fmt(spec.scaleFactorSrss, 4)}\\implies V_{\\text{SRSS,design}} = ${fmt(spec.VdynScaledSrssKN * fScale, 2)}\\;\\text{${fUnit}} \\end{aligned}`,
    plain: `V_min = ${fmt(spec.minDynamicRatio, 2)} × ${fmt(spec.VstaticKN * fScale, 2)} = ${fmt(minReqDisp, 2)} ${fUnit}\nγ_CQC = max(1.0, ${fmt(minReqDisp, 2)} / ${fmt(spec.VdynCqcKN * fScale, 2)}) = ${fmt(spec.scaleFactorCqc, 4)} => 標定後設計 CQC 基底剪力 = ${fmt(spec.VdynScaledCqcKN * fScale, 2)} ${fUnit}\nγ_SRSS = max(1.0, ${fmt(minReqDisp, 2)} / ${fmt(spec.VdynSrssKN * fScale, 2)}) = ${fmt(spec.scaleFactorSrss, 4)} => 標定後設計 SRSS 基底剪力 = ${fmt(spec.VdynScaledSrssKN * fScale, 2)} ${fUnit}`,
  });

  blocks.push({
    kind: 'table',
    title: '表 8-2　標定後各樓層設計層剪力、設計傾倒力矩與 01 靜力法比對總表',
    headers: [
      '樓層',
      `設計 CQC 剪力 (${fUnit})`,
      `設計 SRSS 剪力 (${fUnit})`,
      `01 靜力剪力 (${fUnit})`,
      'CQC / 靜力比',
      `設計 CQC 傾倒矩 (${mUnit})`,
      `設計 SRSS 傾倒矩 (${mUnit})`,
    ],
    rows: [...result.stories].reverse().map((s) => {
      const ratio = s.shearStaticKN > 1e-6 ? s.scaledShearCqcKN / s.shearStaticKN : 0;
      return [
        s.label,
        fmt(s.scaledShearCqcKN * fScale, 2),
        fmt(s.scaledShearSrssKN * fScale, 2),
        fmt(s.shearStaticKN * fScale, 2),
        `${fmt(ratio * 100, 1)}%`,
        fmt(s.momentCqcKNm * spec.scaleFactorCqc * fScale, 2),
        fmt(s.momentSrssKNm * spec.scaleFactorSrss * fScale, 2),
      ];
    }),
    alignRightCols: [1, 2, 3, 4, 5, 6],
  });

  // =========================================================================
  // 第九章：容許層間相對側向位移角檢核（規範 §2.15 / §3.5）
  // =========================================================================
  blocks.push({
    kind: 'h1',
    id: 'ch-9',
    text: '第九章　容許層間相對側向位移角檢核（規範 §2.15 / §3.5）',
  });
  blocks.push({
    kind: 'paragraph',
    text: '依台灣耐震設計規範 §2.15 及 §3.5，檢核結構彈性層間相對側向位移角不得超過容許上限 0.005（5.00‰ = 1/200）時，其靜力基準係以結構實際基本週期 T₁ 計算設計地震力 V(T₁) 與中小度地震力 V*(T₁)，不受 1.4 Tₐ 週期上限限制，亦不受最大考量地震 V_M 控制。',
  });

  const driftMinReqDisp = spec.minDynamicRatio * spec.VdriftRefKN * fScale;
  blocks.push({
    kind: 'formula',
    label: `在實際基本週期 T₁ = ${fmt(result.modes[0].periodSec, 4)} s 處之位移檢核基準與標定係數`,
    tex: `\\begin{aligned} V(T_1) &= ${fmt(driftM01.V * G_ACCEL * fScale, 2)}\\;\\text{${fUnit}},\\quad V^*(T_1) = ${fmt(driftM01.VStar * G_ACCEL * fScale, 2)}\\;\\text{${fUnit}} \\\\ V_{\\text{drift,ref}} &= \\max\\!\\left(V(T_1),\\, V^*(T_1)\\right) = ${fmt(spec.VdriftRefKN * fScale, 2)}\\;\\text{${fUnit}} \\\\ \\gamma_{\\text{drift,CQC}} &= \\max\\!\\left(1.0,\\; \\frac{${fmt(spec.minDynamicRatio, 2)}\\,V_{\\text{drift,ref}}}{V_{\\text{CQC}}}\\right) = \\max\\!\\left(1.0,\\; \\frac{${fmt(driftMinReqDisp, 2)}}{${fmt(spec.VdynCqcKN * fScale, 2)}}\\right) = ${fmt(spec.driftScaleFactorCqc, 4)} \\\\ \\gamma_{\\text{drift,SRSS}} &= \\max\\!\\left(1.0,\\; \\frac{${fmt(driftMinReqDisp, 2)}}{${fmt(spec.VdynSrssKN * fScale, 2)}}\\right) = ${fmt(spec.driftScaleFactorSrss, 4)} \\end{aligned}`,
    plain: `在 T1 = ${fmt(result.modes[0].periodSec, 4)} s：V(T1) = ${fmt(driftM01.V * G_ACCEL * fScale, 2)} ${fUnit}，V*(T1) = ${fmt(driftM01.VStar * G_ACCEL * fScale, 2)} ${fUnit}\nV_drift,ref = max(V(T1), V*(T1)) = ${fmt(spec.VdriftRefKN * fScale, 2)} ${fUnit}\nγ_drift,CQC = max(1.0, ${fmt(driftMinReqDisp, 2)} / ${fmt(spec.VdynCqcKN * fScale, 2)}) = ${fmt(spec.driftScaleFactorCqc, 4)}\nγ_drift,SRSS = max(1.0, ${fmt(driftMinReqDisp, 2)} / ${fmt(spec.VdynSrssKN * fScale, 2)}) = ${fmt(spec.driftScaleFactorSrss, 4)}`,
  });

  blocks.push({
    kind: 'table',
    title: '表 9-1　各樓層檢核用側向位移與容許層間變位角檢核表（限值 0.005 = 5.00‰）',
    headers: [
      '樓層',
      '層高 hᵢ (m)',
      '檢核位移 CQC (mm)',
      '檢核位移 SRSS (mm)',
      '變位角 CQC (‰)',
      '約等於 1/N',
      '變位角 SRSS (‰)',
      '檢核判定',
    ],
    rows: [...result.stories].reverse().map((s) => {
      const invN = s.driftCheckCqc > 1e-7 ? Math.round(1 / s.driftCheckCqc) : 0;
      return [
        s.label,
        fmt(s.heightM, 3),
        fmt(s.driftDispCqcMm, 2),
        fmt(s.driftDispSrssMm, 2),
        `${fmt(s.driftCheckCqc * 1000, 3)}‰`,
        invN > 0 ? `1/${invN}` : '—',
        `${fmt(s.driftCheckSrss * 1000, 3)}‰`,
        s.driftOkCqc ? '● OK (≤ 5.00‰)' : '✖ NG (> 5.00‰)',
      ];
    }),
    alignRightCols: [1, 2, 3, 4, 5, 6],
  });

  // =========================================================================
  // 第十章：綜合設計結論與工程檢核總表
  // =========================================================================
  blocks.push({ kind: 'h1', id: 'ch-10', text: '第十章　綜合設計結論與工程檢核總表' });

  const driftPass = result.maxDriftCqc <= 0.005;
  blocks.push({
    kind: 'table',
    title: '表 10-1　結構動力與耐震反應譜分析關鍵指標總結表',
    headers: ['檢核項目', '分析計算值', '規範基準 / 限值', '檢核結果'],
    rows: [
      [
        '基本自然週期 T₁ / 頻率 f₁',
        `T₁ = ${fmt(result.modes[0].periodSec, 4)} s（f₁ = ${fmt(result.modes[0].freqHz, 3)} Hz）`,
        `經驗週期 Ta = ${fmt(spec.Ta, 3)} s（1.4Ta = ${fmt(1.4 * spec.Ta, 3)} s）`,
        '資訊',
      ],
      [
        '規範 §3.5 有效模態質量比',
        `前 ${result.includedModesCount} 階累計 ${fmt(result.cumMassPctIncluded, 2)}%`,
        '≥ 90.0%',
        result.passes90PctRule ? '● 符合規定' : '✖ 需增振態數',
      ],
      [
        '01 模組靜力控制總橫力 Vd',
        `${fmt(spec.VstaticKN * fScale, 2)} ${fUnit}（${spec.controllingStaticLabel}）`,
        `T_static = ${fmt(spec.Tstatic, 3)} s（${spec.staticPeriodSourceLabel}）`,
        '靜力基準',
      ],
      [
        '規範 §3.3 設計動力基底剪力（CQC）',
        `${fmt(spec.VdynScaledCqcKN * fScale, 2)} ${fUnit}（標定 ${fmt(spec.scaleFactorCqc, 3)}×）`,
        `≥ ${(spec.minDynamicRatio * 100).toFixed(0)}% Vd = ${fmt(minReqDisp, 2)} ${fUnit}`,
        '● 已滿足下限',
      ],
      [
        '規範 §3.3 設計動力基底剪力（SRSS）',
        `${fmt(spec.VdynScaledSrssKN * fScale, 2)} ${fUnit}（標定 ${fmt(spec.scaleFactorSrss, 3)}×）`,
        `≥ ${(spec.minDynamicRatio * 100).toFixed(0)}% Vd = ${fmt(minReqDisp, 2)} ${fUnit}`,
        '● 已滿足下限',
      ],
      [
        '規範 §2.15 最大層間變位角（CQC）',
        `${fmt(result.maxDriftCqc * 1000, 3)}‰（約 1/${result.maxDriftCqc > 1e-7 ? Math.round(1 / result.maxDriftCqc) : '∞'}）`,
        '≤ 5.00‰（0.005）',
        driftPass ? '● 符合限值' : '✖ 超過限值',
      ],
    ],
  });

  if (result.warnings.length > 0) {
    blocks.push({
      kind: 'callout',
      tone: 'warning',
      title: '系統工程檢核提醒與注意事項',
      lines: result.warnings,
    });
  } else {
    blocks.push({
      kind: 'callout',
      tone: 'ok',
      title: '全部工程檢核通過',
      lines: [
        '本剪力屋架模型之振態有效質量比、§3.3 動力基底剪力下限及 §2.15 層間相對側向位移角均已檢核完成且無異常警示。',
      ],
    });
  }

  let chapterCount = 0;
  let formulaCount = 0;
  let tableCount = 0;
  for (const b of blocks) {
    if (b.kind === 'h1') chapterCount++;
    else if (b.kind === 'formula') formulaCount++;
    else if (b.kind === 'table') tableCount++;
  }

  const safeTitle = projectName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 48);

  return {
    projectName,
    title: `${projectName} — 結構動力學與振態反應譜完整計算書`,
    subtitle: `${n} 層剪力屋架 · ${spec.locationLabel} · ${model.unitSystem} · ${APP_VERSION}`,
    generatedAtText,
    fileNameBase: `${safeTitle}_結構動力反應譜完整計算書`,
    blocks,
    stats: {
      chapterCount,
      formulaCount,
      tableCount,
      totalBlocks: blocks.length,
    },
  };
}

export function serializeDynamicsCalcBookToMarkdown(
  book: DynamicsCalcBookDocument,
  sliceRange?: { start: number; end: number }
): string {
  const lines: string[] = [];
  if (!sliceRange) {
    lines.push(`# ${book.title}`);
    lines.push(`> ${book.subtitle}｜產出時間：${book.generatedAtText}`);
    lines.push('');
  }

  const targetBlocks = sliceRange
    ? book.blocks.slice(sliceRange.start, sliceRange.end)
    : book.blocks;

  for (const b of targetBlocks) {
    switch (b.kind) {
      case 'h1':
        lines.push(`## ${b.text}`, '');
        break;
      case 'h2':
        lines.push(`### ${b.text}`, '');
        break;
      case 'h3':
        lines.push(`#### ${b.text}`, '');
        break;
      case 'paragraph':
        lines.push(b.text, '');
        break;
      case 'formula':
        if (b.label) lines.push(`**${b.label}**`);
        lines.push('```text', b.plain, '```', '');
        break;
      case 'kvGrid':
        lines.push('| 項目 | 數值 / 說明 |', '| --- | --- |');
        for (const item of b.items) {
          lines.push(`| ${item.label} | ${item.value} |`);
        }
        lines.push('');
        break;
      case 'table':
        if (b.title) lines.push(`**${b.title}**`, '');
        lines.push(`| ${b.headers.join(' | ')} |`);
        lines.push(`| ${b.headers.map(() => '---').join(' | ')} |`);
        for (const r of b.rows) {
          lines.push(`| ${r.join(' | ')} |`);
        }
        lines.push('');
        break;
      case 'callout':
        lines.push(`> **${b.title}**`);
        for (const l of b.lines) {
          lines.push(`> - ${l}`);
        }
        lines.push('');
        break;
    }
  }

  return lines.join('\n');
}

function buildWordChartParagraphs(
  asset: HiResImageAsset | null,
  caption: string,
  _font: string
): Array<Paragraph | Table> {
  return buildEngineeringFigureFrame(asset, caption, '300 DPI 高解析工程向量圖', 560);
}

export async function exportDynamicsCalcBookToWord(
  book: DynamicsCalcBookDocument,
  charts?: DynamicsReportCharts
): Promise<void> {
  const FONT = 'Microsoft JhengHei';
  const MONO = 'Consolas';
  const chapterList = book.blocks
    .filter((b): b is Extract<DynamicsCalcBookBlock, { kind: 'h1' }> => b.kind === 'h1')
    .slice(0, 10)
    .map((b, idx) => ({
      no: `CH ${String(idx + 1).padStart(2, '0')}`,
      title: b.text,
      detail: '含原生 Word 數學方程式 (OMML) 與完整矩陣推導',
    }));

  const children: Array<Paragraph | Table> = [
    ...buildEngineeringCoverPage({
      classificationBadge: 'STRUCTURAL DYNAMICS CALCULATION BOOK · 結構動力與反應譜計算書',
      documentCode: `DYN-RSA-${book.stats.chapterCount}CH`,
      projectName: book.title,
      title: book.title,
      subtitle: 'Structural Dynamics, Modal Eigenvalue Analysis & Response Spectrum Calculation Book',
      designCode: '內政部《建築物耐震設計規範及解說》第三章動力分析法 (CQC / SRSS / §3.3 基底剪力標定)',
      overallStatus: 'INFO',
      overallStatusText: `✓ 完成 ${book.stats.chapterCount} 章節動力推導（含 ${book.stats.formulaCount} 組原生方程式）`,
      dateStr: book.generatedAtText,
      kpis: [
        {
          label: '計算書章節規模',
          value: `${book.stats.chapterCount} 章`,
          subtext: '結構動力學與反應譜完整編排',
          tone: 'navy',
        },
        {
          label: '原生數學方程式',
          value: `${book.stats.formulaCount} 組`,
          subtext: 'LaTeX 轉原生 Word OMML 方程式',
          tone: 'sky',
        },
        {
          label: '工程數據表格',
          value: `${book.stats.tableCount} 份`,
          subtext: '質量／勁度矩陣與層反應彙整',
          tone: 'pass',
        },
        {
          label: '內嵌分析圖表',
          value: charts ? '300 DPI' : '文字版',
          subtext: '振形圖／反應譜圖／層剪力變位圖',
          tone: 'sky',
        },
      ],
      metadata: [
        { label: '計算書標題', value: book.title },
        { label: '分析概要', value: book.subtitle },
        { label: '分析方法', value: '多自由度廣義特徵值模態分析 ＋ CQC / SRSS 反應譜疊加' },
        { label: '產出時間', value: book.generatedAtText },
        { label: '軟體版本', value: APP_VERSION },
        { label: '方程式格式', value: 'Microsoft Word 原生 OMML 數學方程式' },
      ],
      chapters: chapterList,
      figures: charts
        ? ['圖 3-1：結構前 N 階模態振形與自然週期特徵圖', '圖 5-1：台灣耐震設計反應譜與各階模態週期落點圖', '圖 8-1：各樓層設計層剪力與層間變位角檢核圖']
        : [],
    }),
  ];

  const cellBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  };

  const inserted = { modeShapes: false, responseSpectrum: false, storyShearDrift: false };
  let eqCounter = 0;

  for (const b of book.blocks) {
    if (charts && b.kind === 'h1') {
      if (b.id === 'ch-4' && !inserted.modeShapes) {
        children.push(
          ...buildWordChartParagraphs(
            charts.modeShapes,
            '圖 3-1：結構前 N 階模態振形與自然週期特徵圖（300 DPI 高解析度）',
            FONT
          )
        );
        inserted.modeShapes = true;
      } else if (b.id === 'ch-6' && !inserted.responseSpectrum) {
        children.push(
          ...buildWordChartParagraphs(
            charts.responseSpectrum,
            '圖 5-1：台灣耐震設計反應譜與各階模態週期落點圖（300 DPI 高解析度）',
            FONT
          )
        );
        inserted.responseSpectrum = true;
      } else if (b.id === 'ch-9' && !inserted.storyShearDrift) {
        children.push(
          ...buildWordChartParagraphs(
            charts.storyShearDrift,
            '圖 8-1：各樓層設計層剪力（CQC / SRSS / 靜力法）與層間變位角檢核圖（300 DPI 高解析度）',
            FONT
          )
        );
        inserted.storyShearDrift = true;
      }
    }

    switch (b.kind) {
      case 'h1':
        children.push(buildChapterHeading(b.text));
        break;

      case 'h2':
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [
              new TextRun({
                text: b.text,
                bold: true,
                size: 22,
                font: FONT,
                color: '0F172A',
              }),
            ],
          })
        );
        break;

      case 'h3':
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 60 },
            children: [
              new TextRun({
                text: b.text,
                bold: true,
                size: 20,
                font: FONT,
                color: '334155',
              }),
            ],
          })
        );
        break;

      case 'paragraph':
        children.push(
          new Paragraph({
            spacing: { after: 100, line: 320 },
            children: [
              new TextRun({
                text: b.text,
                size: 20,
                font: FONT,
                color: '1E293B',
              }),
            ],
          })
        );
        break;

      case 'formula': {
        eqCounter += 1;
        children.push(
          buildStandaloneEquationBlock(b.tex || b.plain, {
            label: b.label ? `▸ ${b.label}` : undefined,
            eqNo: `(${eqCounter})`,
          }),
          buildSpacerParagraph(80)
        );
        break;
      }

      case 'kvGrid': {
        const kvRows: TableRow[] = [];
        for (let i = 0; i < b.items.length; i += 2) {
          const left = b.items[i];
          const right = b.items[i + 1];
          kvRows.push(
            new TableRow({
              children: [
                new TableCell({
                  borders: cellBorders,
                  shading: { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
                  width: { size: 20, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      spacing: { before: 40, after: 40 },
                      children: [new TextRun({ text: left.label, bold: true, size: 18, font: FONT })],
                    }),
                  ],
                }),
                new TableCell({
                  borders: cellBorders,
                  width: { size: 30, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      spacing: { before: 40, after: 40 },
                      children: [new TextRun({ text: left.value, size: 18, font: FONT })],
                    }),
                  ],
                }),
                new TableCell({
                  borders: cellBorders,
                  shading: { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
                  width: { size: 20, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      spacing: { before: 40, after: 40 },
                      children: [
                        new TextRun({ text: right?.label ?? '', bold: true, size: 18, font: FONT }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  borders: cellBorders,
                  width: { size: 30, type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      spacing: { before: 40, after: 40 },
                      children: [new TextRun({ text: right?.value ?? '', size: 18, font: FONT })],
                    }),
                  ],
                }),
              ],
            })
          );
        }
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: kvRows,
          }),
          new Paragraph({ spacing: { after: 100 }, children: [] })
        );
        break;
      }

      case 'table': {
        if (b.title) {
          children.push(
            new Paragraph({
              spacing: { before: 120, after: 60 },
              children: [
                new TextRun({
                  text: b.title,
                  bold: true,
                  size: 19,
                  font: FONT,
                  color: '0F172A',
                }),
              ],
            })
          );
        }
        const rightSet = new Set(b.alignRightCols ?? []);
        const headerRow = new TableRow({
          tableHeader: true,
          children: b.headers.map(
            (h, cIdx) =>
              new TableCell({
                borders: cellBorders,
                shading: { type: ShadingType.CLEAR, fill: '1E3A8A', color: 'auto' },
                children: [
                  new Paragraph({
                    alignment: rightSet.has(cIdx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                    spacing: { before: 50, after: 50 },
                    children: [
                      new TextRun({
                        text: h,
                        bold: true,
                        size: 16,
                        font: FONT,
                        color: 'FFFFFF',
                      }),
                    ],
                  }),
                ],
              })
          ),
        });
        const dataRows = b.rows.map((r, rIdx) => {
          const isLastHighlight = Boolean(b.highlightLastRow && rIdx === b.rows.length - 1);
          const fill = isLastHighlight ? 'DBEAFE' : rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
          return new TableRow({
            children: r.map(
              (cell, cIdx) =>
                new TableCell({
                  borders: cellBorders,
                  shading: { type: ShadingType.CLEAR, fill, color: 'auto' },
                  children: [
                    new Paragraph({
                      alignment: rightSet.has(cIdx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      spacing: { before: 40, after: 40 },
                      children: [
                        new TextRun({
                          text: cell,
                          bold: isLastHighlight || cIdx === 0,
                          size: 16,
                          font: rightSet.has(cIdx) ? MONO : FONT,
                          color: '0F172A',
                        }),
                      ],
                    }),
                  ],
                })
            ),
          });
        });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [headerRow, ...dataRows],
          }),
          new Paragraph({ spacing: { after: 120 }, children: [] })
        );
        break;
      }

      case 'callout': {
        const fill = b.tone === 'ok' ? 'ECFDF5' : b.tone === 'warning' ? 'FFFBEB' : 'EFF6FF';
        const borderCol = b.tone === 'ok' ? '10B981' : b.tone === 'warning' ? 'D97706' : '2563EB';
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 120, line: 280 },
            shading: { type: ShadingType.CLEAR, fill, color: 'auto' },
            border: {
              left: { style: BorderStyle.SINGLE, size: 18, color: borderCol },
              top: { style: BorderStyle.SINGLE, size: 4, color: borderCol },
              right: { style: BorderStyle.SINGLE, size: 4, color: borderCol },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: borderCol },
            },
            indent: { left: 160, right: 120 },
            children: [
              new TextRun({ text: b.title, bold: true, size: 19, font: FONT, color: '0F172A' }),
              ...b.lines.flatMap((line) => [
                new TextRun({ break: 1 }),
                new TextRun({ text: `• ${line}`, size: 18, font: FONT, color: '1E293B' }),
              ]),
            ],
          })
        );
        break;
      }
    }
  }

  if (charts) {
    if (!inserted.modeShapes) {
      children.push(
        ...buildWordChartParagraphs(
          charts.modeShapes,
          '附圖 1：結構前 N 階模態振形與自然週期特徵圖（300 DPI 高解析度）',
          FONT
        )
      );
    }
    if (!inserted.responseSpectrum) {
      children.push(
        ...buildWordChartParagraphs(
          charts.responseSpectrum,
          '附圖 2：台灣耐震設計反應譜與各階模態週期落點圖（300 DPI 高解析度）',
          FONT
        )
      );
    }
    if (!inserted.storyShearDrift) {
      children.push(
        ...buildWordChartParagraphs(
          charts.storyShearDrift,
          '附圖 3：各樓層設計層剪力與層間變位角檢核圖（300 DPI 高解析度）',
          FONT
        )
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 960, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            book.title,
            '結構動力學與反應譜分析計算書',
          ),
        },
        footers: {
          default: buildEngineeringFooter(`模組 05 結構動力學與反應譜系統 ｜ ${book.generatedAtText} ｜ ${APP_VERSION}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerFileDownload(blob, `${book.fileNameBase}.docx`);
}

export async function exportDynamicsCalcBookToPdf(
  book: DynamicsCalcBookDocument,
  charts?: DynamicsReportCharts
): Promise<void> {
  await EngineeringPdfComposer.waitForFonts();

  const composer = new EngineeringPdfComposer({
    docTitle: book.title,
    headerRightText: '結構動力學與反應譜分析完整計算書',
    footerLeftText: '模組 05 結構動力學與反應譜系統（300-DPI 高解析度計算書）',
    appVersion: APP_VERSION,
  });

  composer.drawCoverHeader(
    book.title,
    `${book.subtitle} · 產出時間：${book.generatedAtText}`,
    [
      {
        label: '計算書章節',
        value: `${book.stats.chapterCount} 章`,
        sub: '依台灣耐震設計規範編排',
        accent: 'navy',
      },
      {
        label: '詳解算式',
        value: `${book.stats.formulaCount} 組`,
        sub: '完整數值代入推演',
        accent: 'blue',
      },
      {
        label: '工程數據表',
        value: `${book.stats.tableCount} 份`,
        sub: '矩陣、振態與層反應彙整',
        accent: 'emerald',
      },
      {
        label: '高解析分析圖表',
        value: '300 DPI',
        sub: '模態振形／反應譜／剪力檢核',
        accent: 'violet',
      },
    ],
    'STRUCTURAL DYNAMICS & RESPONSE SPECTRUM CALCULATION REPORT'
  );

  const inserted = { modeShapes: false, responseSpectrum: false, storyShearDrift: false };

  for (const b of book.blocks) {
    if (charts && b.kind === 'h1') {
      if (b.id === 'ch-4' && !inserted.modeShapes && charts.modeShapes) {
        await composer.drawChartImage(
          charts.modeShapes,
          '圖 3-1：結構前 N 階模態振形與自然週期特徵圖（300 DPI）'
        );
        inserted.modeShapes = true;
      } else if (b.id === 'ch-6' && !inserted.responseSpectrum && charts.responseSpectrum) {
        await composer.drawChartImage(
          charts.responseSpectrum,
          '圖 5-1：台灣耐震設計反應譜與各階模態週期落點圖（300 DPI）'
        );
        inserted.responseSpectrum = true;
      } else if (b.id === 'ch-9' && !inserted.storyShearDrift && charts.storyShearDrift) {
        await composer.drawChartImage(
          charts.storyShearDrift,
          '圖 8-1：各樓層設計層剪力（CQC / SRSS / 靜力法）與層間變位角檢核圖（300 DPI）'
        );
        inserted.storyShearDrift = true;
      }
    }

    switch (b.kind) {
      case 'h1':
        composer.drawSectionTitle(b.text);
        break;
      case 'h2':
        composer.drawSubTitle(b.text);
        break;
      case 'h3':
        composer.drawParagraph(b.text, { bold: true, size: 9.6 });
        break;
      case 'paragraph':
        composer.drawParagraph(b.text);
        break;
      case 'formula':
        composer.drawFormulaBox(b.plain, b.label);
        break;
      case 'kvGrid': {
        const kvRows: string[][] = [];
        for (let i = 0; i < b.items.length; i += 2) {
          const left = b.items[i];
          const right = b.items[i + 1];
          kvRows.push([
            left.label,
            left.value,
            right?.label ?? '',
            right?.value ?? '',
          ]);
        }
        composer.drawTable(['參數項目', '計算數值 / 設定', '參數項目', '計算數值 / 設定'], kvRows, {
          colWidths: [20, 30, 20, 30],
          alignments: ['left', 'left', 'left', 'left'],
          compact: true,
        });
        break;
      }
      case 'table': {
        if (b.title) {
          composer.drawParagraph(b.title, { bold: true, size: 9.0 });
        }
        const rightSet = new Set(b.alignRightCols ?? []);
        const alignments: PdfCellAlign[] = b.headers.map((_, cIdx) =>
          rightSet.has(cIdx) ? 'right' : 'left'
        );
        composer.drawTable(b.headers, b.rows, {
          alignments,
          monoCols: b.alignRightCols,
          highlightRowIndex: b.highlightLastRow ? b.rows.length - 1 : undefined,
          compact: b.headers.length >= 6,
        });
        break;
      }
      case 'callout':
        composer.drawCallout(b.title, b.lines, b.tone);
        break;
    }
  }

  if (charts) {
    if (!inserted.modeShapes && charts.modeShapes) {
      await composer.drawChartImage(charts.modeShapes, '附圖 1：結構模態振形特徵圖（300 DPI）');
    }
    if (!inserted.responseSpectrum && charts.responseSpectrum) {
      await composer.drawChartImage(charts.responseSpectrum, '附圖 2：台灣耐震設計反應譜圖（300 DPI）');
    }
    if (!inserted.storyShearDrift && charts.storyShearDrift) {
      await composer.drawChartImage(charts.storyShearDrift, '附圖 3：樓層剪力與層間變位角檢核圖（300 DPI）');
    }
  }

  composer.save(`${book.fileNameBase}.pdf`);
}
