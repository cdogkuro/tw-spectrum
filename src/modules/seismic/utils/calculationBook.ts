import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { PERIOD_METHOD_LABELS } from '../engine/spectrumEngine';
import { downloadBlob } from '../storage/spectrumStorage';
import type { SpectrumResult } from '../types/spectrum';
import { APP_VERSION } from '../../../config/version';
import {
  buildChapterHeading,
  buildEngineeringCoverPage,
  buildEngineeringFigureFrame,
  buildEngineeringFooter,
  buildEngineeringHeader,
  buildEngineeringSectionProps,
  buildFormulaDerivationCard,
  buildSpacerParagraph,
  buildSubHeading,
  ENG_COLOR,
  ENG_FONT_CJK,
} from '../../../utils/engineeringDocxEngine';
import { escapeXml, svgStringToHiResPng } from '../../../utils/hiresReportEngine';

export interface FormulaDerivation {
  zoneLabel: string;
  formulaExpr: string;
  steps: string[];
  resultLine: string;
}

export function deriveSaFormula(
  type: 'DBE' | 'MCE',
  res: SpectrumResult
): FormulaDerivation {
  const T = res.usedPeriod;
  const sShort = type === 'DBE' ? res.Sds : res.Sms;
  const s1 = type === 'DBE' ? res.Sd1 : res.Sm1;
  const t0Orig = type === 'DBE' ? res.T0 : res.T0Mce;
  const t0 = type === 'DBE' ? res.T0Damped : res.T0MceDamped;
  const saVal = type === 'DBE' ? res.saDStruct : res.saMStruct;
  const sShortLabel = type === 'DBE' ? 'SDS' : 'SMS';
  const s1Label = type === 'DBE' ? 'SD1' : 'SM1';
  const t0Label = type === 'DBE' ? 'T0D' : 'T0M';
  const saLabel = type === 'DBE' ? 'SaD' : 'SaM';

  const ts = 0.2 * t0;
  const tl = 2.5 * t0;
  const sMod = sShort / res.bs;

  if (T <= ts) {
    const factor = 0.4 + (0.6 * T) / ts;
    return {
      zoneLabel: `極短週期（T = ${T.toFixed(3)} ≤ 0.2${t0Label} = ${ts.toFixed(3)} sec）`,
      formulaExpr: `${saLabel} = (${sShortLabel}/Bs) × [0.4 + 0.6 × T / (0.2${t0Label})]`,
      steps: [
        `${sShortLabel}/Bs = ${sShort.toFixed(3)} / ${res.bs.toFixed(2)} = ${sMod.toFixed(4)}`,
        `${saLabel} = ${sMod.toFixed(4)} × [0.4 + 0.6 × ${T.toFixed(3)} / ${ts.toFixed(3)}] = ${sMod.toFixed(4)} × ${factor.toFixed(4)}`,
      ],
      resultLine: `∴ ${saLabel}(T=${T.toFixed(3)}s) = ${saVal.toFixed(4)} g`,
    };
  }
  if (T <= t0) {
    return {
      zoneLabel: `短週期平台（0.2${t0Label} = ${ts.toFixed(3)} < T = ${T.toFixed(3)} ≤ ${t0Label} = ${t0.toFixed(3)} sec）`,
      formulaExpr: `${saLabel} = ${sShortLabel} / Bs`,
      steps: [
        `${saLabel} = ${sShort.toFixed(3)} / ${res.bs.toFixed(2)}`,
      ],
      resultLine: `∴ ${saLabel}(T=${T.toFixed(3)}s) = ${saVal.toFixed(4)} g`,
    };
  }
  if (T <= tl) {
    if (res.isTaipei) {
      return {
        zoneLabel: `中長週期（${t0Label} = ${t0.toFixed(3)} < T = ${T.toFixed(3)} ≤ 2.5${t0Label} = ${tl.toFixed(3)} sec）`,
        formulaExpr: `${saLabel} = (${t0Label}_orig × ${sShortLabel}) / (B1 × T)`,
        steps: [
          `${saLabel} = (${t0Orig.toFixed(2)} × ${sShort.toFixed(3)}) / (${res.b1.toFixed(2)} × ${T.toFixed(3)})`,
        ],
        resultLine: `∴ ${saLabel}(T=${T.toFixed(3)}s) = ${saVal.toFixed(4)} g`,
      };
    }
    return {
      zoneLabel: `中長週期（${t0Label} = ${t0.toFixed(3)} < T = ${T.toFixed(3)} ≤ 2.5${t0Label} = ${tl.toFixed(3)} sec）`,
      formulaExpr: `${saLabel} = ${s1Label} / (B1 × T)`,
      steps: [
        `${saLabel} = ${s1.toFixed(3)} / (${res.b1.toFixed(2)} × ${T.toFixed(3)})`,
      ],
      resultLine: `∴ ${saLabel}(T=${T.toFixed(3)}s) = ${saVal.toFixed(4)} g`,
    };
  }
  return {
    zoneLabel: `長週期（T = ${T.toFixed(3)} > 2.5${t0Label} = ${tl.toFixed(3)} sec）`,
    formulaExpr: `${saLabel} = 0.4 × ${sShortLabel} / Bs`,
    steps: [
      `${saLabel} = 0.4 × ${sShort.toFixed(3)} / ${res.bs.toFixed(2)}`,
    ],
    resultLine: `∴ ${saLabel}(T=${T.toFixed(3)}s) = ${saVal.toFixed(4)} g`,
  };
}

export function deriveFuFormula(
  type: 'DBE' | 'MCE',
  res: SpectrumResult
): FormulaDerivation {
  const T = res.usedPeriod;
  const t0 = type === 'DBE' ? res.T0Damped : res.T0MceDamped;
  const rCap = type === 'DBE' ? res.Ra : res.R;
  const fuVal = type === 'DBE' ? res.fuDbe : res.fuMce;
  const rSymbol = type === 'DBE' ? 'Ra' : 'R';
  const t0Symbol = type === 'DBE' ? 'T0D' : 'T0M';
  const fuSymbol = type === 'DBE' ? 'Fu' : 'FuM';
  const sqrtTerm = Math.sqrt(Math.max(1, 2 * rCap - 1));

  if (T >= t0) {
    return {
      zoneLabel: `因 T (${T.toFixed(3)}s) ≥ ${t0Symbol} (${t0.toFixed(3)}s)`,
      formulaExpr: `公式 (2-12a)：${fuSymbol} = ${rSymbol}`,
      steps: [`${fuSymbol} = ${rCap.toFixed(3)}`],
      resultLine: `∴ ${fuSymbol} = ${fuVal.toFixed(3)}`,
    };
  }
  if (T >= 0.6 * t0) {
    const ratio = (T - 0.6 * t0) / (0.4 * t0);
    return {
      zoneLabel: `因 0.6${t0Symbol} (${(0.6 * t0).toFixed(3)}s) ≤ T (${T.toFixed(3)}s) < ${t0Symbol} (${t0.toFixed(3)}s)`,
      formulaExpr: `公式 (2-12b)：${fuSymbol} = √(2${rSymbol}-1) + (${rSymbol} - √(2${rSymbol}-1)) × (T - 0.6${t0Symbol}) / (0.4${t0Symbol})`,
      steps: [
        `√(2×${rCap.toFixed(3)} - 1) = ${sqrtTerm.toFixed(3)}`,
        `${fuSymbol} = ${sqrtTerm.toFixed(3)} + (${rCap.toFixed(3)} - ${sqrtTerm.toFixed(3)}) × ${ratio.toFixed(3)}`,
      ],
      resultLine: `∴ ${fuSymbol} = ${fuVal.toFixed(3)}`,
    };
  }
  if (T >= 0.2 * t0) {
    return {
      zoneLabel: `因 0.2${t0Symbol} (${(0.2 * t0).toFixed(3)}s) ≤ T (${T.toFixed(3)}s) < 0.6${t0Symbol} (${(0.6 * t0).toFixed(3)}s)`,
      formulaExpr: `公式 (2-12c)：${fuSymbol} = √(2${rSymbol}-1)`,
      steps: [`${fuSymbol} = √(2×${rCap.toFixed(3)} - 1)`],
      resultLine: `∴ ${fuSymbol} = ${fuVal.toFixed(3)}`,
    };
  }
  const ratio = T / (0.2 * t0);
  return {
    zoneLabel: `因 T (${T.toFixed(3)}s) < 0.2${t0Symbol} (${(0.2 * t0).toFixed(3)}s)`,
    formulaExpr: `公式 (2-12d)：${fuSymbol} = 1 + (√(2${rSymbol}-1) - 1) × T / (0.2${t0Symbol})`,
    steps: [
      `√(2×${rCap.toFixed(3)} - 1) = ${sqrtTerm.toFixed(3)}`,
      `${fuSymbol} = 1 + (${sqrtTerm.toFixed(3)} - 1) × ${ratio.toFixed(3)}`,
    ],
    resultLine: `∴ ${fuSymbol} = ${fuVal.toFixed(3)}`,
  };
}

export function describeRatioModification(ratio: number, modified: number, symbol: string): string {
  if (ratio <= 0.3) {
    return `因 ${symbol} = ${ratio.toFixed(4)} ≤ 0.30，故 (${symbol})m = ${modified.toFixed(4)}`;
  }
  if (ratio < 0.8) {
    return `因 0.30 < ${symbol} = ${ratio.toFixed(4)} < 0.80，故 (${symbol})m = 0.52 × ${ratio.toFixed(4)} + 0.144 = ${modified.toFixed(4)}`;
  }
  return `因 ${symbol} = ${ratio.toFixed(4)} ≥ 0.80，故 (${symbol})m = 0.70 × ${ratio.toFixed(4)} = ${modified.toFixed(4)}`;
}

export function buildPlainTextCalculationBook(
  projectName: string,
  res: SpectrumResult,
  appVersion: string = APP_VERSION
): string {
  const now = new Date().toLocaleString('zh-TW', { hour12: false });
  const hr = '='.repeat(64);
  const subHr = '-'.repeat(64);
  const sadDer = deriveSaFormula('DBE', res);
  const samDer = deriveSaFormula('MCE', res);
  const fuDbeDer = deriveFuFormula('DBE', res);
  const fuMceDer = deriveFuFormula('MCE', res);

  const lines: string[] = [
    hr,
    '建築物耐震設計反應譜及設計地震力計算報告書',
    `專案名稱：${projectName || `${res.locationLabel} 耐震分析`}`,
    `計算日期：${now}`,
    `系統版本：${appVersion}`,
    hr,
    '',
    '一、工址資訊',
    subHr,
    `  工址位置：${res.locationLabel}`,
    `  地盤分類：${res.soilLabel}`,
    ...(res.isTaipei
      ? [`  台北盆地微分區：${res.taipeiZoneLabel}（依規範表 2-6(c)）`]
      : [
          `  基準震區係數 (DBE)：SsD = ${res.baseSsD.toFixed(3)}，S1D = ${res.baseS1D.toFixed(3)}`,
          `  基準震區係數 (MCE)：SsM = ${res.baseSsM.toFixed(3)}，S1M = ${res.baseS1M.toFixed(3)}`,
        ]),
    `  有效阻尼比 ξ = ${res.dampingRatio.toFixed(1)}%（Bs = ${res.bs.toFixed(2)}，B1 = ${res.b1.toFixed(2)}，規範表 3-1）`,
  ];

  if (res.nearFaultActive) {
    lines.push('');
    lines.push('  ★ 近斷層效應已啟用（規範表 2-3-1 至 2-3-4，多斷層包絡分析）');
    for (const fd of res.faultDetails) {
      const distStr = Number.isInteger(fd.distanceKm)
        ? fd.distanceKm.toFixed(1)
        : String(Number(fd.distanceKm.toFixed(4)));
      lines.push(
        `    · ${fd.name}（距離 ${distStr} km）：SsD=${fd.SSD.toFixed(3)}, S1D=${fd.S1D.toFixed(3)}, SsM=${fd.SSM.toFixed(3)}, S1M=${fd.S1M.toFixed(3)}`
      );
    }
    lines.push(
      `  包絡採用係數：SsD=${res.ssD.toFixed(3)}, S1D=${res.s1D.toFixed(3)}, SsM=${res.ssM.toFixed(3)}, S1M=${res.s1M.toFixed(3)}`
    );
  }

  lines.push('');
  lines.push('二、工址放大係數計算（依規範表 2-4）');
  lines.push(subHr);
  if (res.isTaipei) {
    lines.push(`  ${res.taipeiZoneLabel} 依規範表 2-6(c) 直接給定 SDS 與 SMS，不需計算 Fa、Fv。`);
  } else {
    lines.push(`  2.1 設計地震 (DBE)：Fa = ${res.faD?.toFixed(2)}，Fv = ${res.fvD?.toFixed(2)}`);
    lines.push(`  2.2 最大考量地震 (MCE)：Fa = ${res.faM?.toFixed(2)}，Fv = ${res.fvM?.toFixed(2)}`);
    if (res.nearFaultActive && res.baseFaD !== null && res.baseFvD !== null) {
      lines.push(
        `  2.3 一般工址基準 (用於 V*)：Fa = ${res.baseFaD.toFixed(2)}，Fv = ${res.baseFvD.toFixed(2)}，SDS_base = ${res.baseSds?.toFixed(3)}，SD1_base = ${res.baseSd1?.toFixed(3)}`
      );
    }
  }

  lines.push('');
  lines.push('三、設計地震參數 (DBE) — 依規範 2.3 節與表 3-2/3-3');
  lines.push(subHr);
  lines.push(`  3.1 短週期設計譜加速度係數 SDS = ${res.Sds.toFixed(3)} g（阻尼修正 SDS/Bs = ${res.SdsDamped.toFixed(3)} g）`);
  lines.push(`  3.2 一秒週期設計譜加速度係數 SD1 = ${res.Sd1.toFixed(3)} g（阻尼修正 SD1/B1 = ${(res.Sd1 / res.b1).toFixed(3)} g）`);
  lines.push(`  3.3 設計地震轉換週期 T0D（原始）= ${res.T0.toFixed(3)} sec`);
  lines.push(`  3.4 阻尼修正轉換週期 T0D_damped = ${res.T0Damped.toFixed(3)} sec（0.2T0D = ${res.tsD.toFixed(3)}s，2.5T0D = ${res.tlD.toFixed(3)}s）`);

  lines.push('');
  lines.push('四、最大考量地震參數 (MCE) — 依規範 2.3 節');
  lines.push(subHr);
  lines.push(`  4.1 短週期最大考量譜加速度係數 SMS = ${res.Sms.toFixed(3)} g（阻尼修正 SMS/Bs = ${res.SmsDamped.toFixed(3)} g）`);
  lines.push(`  4.2 一秒週期最大考量譜加速度係數 SM1 = ${res.Sm1.toFixed(3)} g（阻尼修正 SM1/B1 = ${(res.Sm1 / res.b1).toFixed(3)} g）`);
  lines.push(`  4.3 最大考量地震轉換週期 T0M（原始）= ${res.T0Mce.toFixed(3)} sec`);
  lines.push(`  4.4 阻尼修正轉換週期 T0M_damped = ${res.T0MceDamped.toFixed(3)} sec`);

  lines.push('');
  lines.push('五、建築物用途與結構參數');
  lines.push(subHr);
  lines.push(`  5.1 建築物高度 hn = ${res.buildingHeight.toFixed(2)} m`);
  lines.push(`  5.2 基本週期經驗公式：${PERIOD_METHOD_LABELS[res.periodMethod]}`);
  lines.push(`  5.3 經驗基本週期 T = ${res.empiricalPeriod.toFixed(3)} sec（上限 1.4T = ${res.maxAllowedPeriod.toFixed(3)} sec）`);
  lines.push(`  5.4 採用分析週期 T_struct = ${res.usedPeriod.toFixed(3)} sec${res.isCustomPeriod ? '（自訂週期）' : '（經驗公式）'}`);
  lines.push(`  5.5 建築物用途類別：${res.buildingClass}（用途係數 I = ${res.importanceFactor.toFixed(2)}）`);
  lines.push(`  5.6 起始降伏地震力放大倍數 αy = ${res.alphaY.toFixed(2)}`);
  lines.push(`  5.7 結構系統：${res.structuralSystemLabel}`);
  lines.push(`  5.8 韌性容量 R = ${res.R.toFixed(2)}，容許韌性容量 Ra = ${res.Ra.toFixed(3)}（${res.isTaipei ? '公式 2-11：1+(R-1)/2.0' : '公式 2-10：1+(R-1)/1.5'}）`);
  lines.push(`  5.9 高度限制：${res.heightLimit === null ? '無限制' : `${res.heightLimit} m`}${res.heightExceedsLimit ? '【警告：建築高度超過系統限制】' : ''}`);
  lines.push(`  5.10 建築物重量 W = ${res.weight.toFixed(1)} tf`);

  lines.push('');
  lines.push('六、設計地震力計算（依規範 2.2 節與 2.10 節）');
  lines.push(subHr);
  lines.push(`  6.1 設計譜加速度 SaD(T) 與最大考量譜加速度 SaM(T)`);
  lines.push(`    [DBE] ${sadDer.zoneLabel}`);
  lines.push(`          ${sadDer.formulaExpr}`);
  sadDer.steps.forEach((s) => lines.push(`          ${s}`));
  lines.push(`          ${sadDer.resultLine}`);
  lines.push(`    [MCE] ${samDer.zoneLabel}`);
  lines.push(`          ${samDer.formulaExpr}`);
  samDer.steps.forEach((s) => lines.push(`          ${s}`));
  lines.push(`          ${samDer.resultLine}`);
  lines.push(
    `    ※ 規範無獨立中小度反應譜，中小度地震力 V* 係採設計地震譜 SaD${res.nearFaultActive ? ',base（不計近斷層放大）' : ''}(T) 依 2.10.1 節公式計算`
  );

  lines.push('');
  lines.push(`  6.2 結構系統地震力折減係數 Fu(DBE)／FuM(MCE) 與修正比值`);
  lines.push(`    [DBE] 使用容許韌性容量 Ra = ${res.Ra.toFixed(3)}（公式 2-12）`);
  lines.push(`          ${fuDbeDer.zoneLabel}`);
  lines.push(`          ${fuDbeDer.formulaExpr}`);
  fuDbeDer.steps.forEach((s) => lines.push(`          ${s}`));
  lines.push(`          ${fuDbeDer.resultLine}`);
  lines.push(`    [MCE] 使用韌性容量 R = ${res.R.toFixed(2)}（公式 2-12，以 R 取代 Ra）`);
  lines.push(`          ${fuMceDer.zoneLabel}`);
  lines.push(`          ${fuMceDer.formulaExpr}`);
  fuMceDer.steps.forEach((s) => lines.push(`          ${s}`));
  lines.push(`          ${fuMceDer.resultLine}`);
  lines.push(`          SaM/FuM = ${res.saMStruct.toFixed(4)} / ${res.fuMce.toFixed(3)} = ${res.samFumRatio.toFixed(4)}`);
  lines.push(`          ${describeRatioModification(res.samFumRatio, res.samFumM, 'SaM/FuM')}`);

  lines.push('');
  lines.push(`  6.3 修正 SaD/Fu 比值（公式 2-2）`);
  lines.push(`    SaD/Fu = ${res.saDStruct.toFixed(4)} / ${res.fuDbe.toFixed(3)} = ${res.sadFuRatio.toFixed(4)}`);
  lines.push(`    ${describeRatioModification(res.sadFuRatio, res.sadFuM, 'SaD/Fu')}`);

  lines.push('');
  lines.push(`  6.4 計算項目一：避免設計地震無法修復之設計地震力 V（公式 2-1）`);
  lines.push(`    V = [I / (1.4 × αy)] × (SaD/Fu)m × W`);
  lines.push(`      = [${res.importanceFactor.toFixed(2)} / (1.4 × ${res.alphaY.toFixed(2)})] × ${res.sadFuM.toFixed(4)} × ${res.weight.toFixed(1)}`);
  lines.push(`      = ${res.V.toFixed(3)} tf`);

  const vStarDivisor = res.isTaipei ? '3.5' : '4.2';
  const vStarFormula = res.isTaipei ? '公式 2-16b, 台北盆地' : '公式 2-16a, 一般工址';
  lines.push('');
  lines.push(`  6.5 計算項目二：避免中小度地震降伏之設計地震力 V*（${vStarFormula}）`);
  if (res.nearFaultActive) {
    lines.push(`    ※ 依規範中小度地震不計近斷層放大，採一般工址基準 SaD_base(T) = ${res.baseSaDStruct.toFixed(4)} g`);
    lines.push(`    基準 (SaD/Fu)m = ${res.baseSadFuM.toFixed(4)}`);
  }
  lines.push(`    V* = [(I × Fu) / (${vStarDivisor} × αy)] × (SaD/Fu)m_base × W`);
  lines.push(`       = [(${res.importanceFactor.toFixed(2)} × ${res.fuDbe.toFixed(3)}) / (${vStarDivisor} × ${res.alphaY.toFixed(2)})] × ${res.baseSadFuM.toFixed(4)} × ${res.weight.toFixed(1)}`);
  lines.push(`       = ${res.VStar.toFixed(3)} tf`);

  lines.push('');
  lines.push(`  6.6 計算項目三：避免最大考量地震崩塌之設計地震力 Vm（公式 2-16c）`);
  lines.push(`    Vm = [I / (1.4 × αy)] × (SaM/FuM)m × W（FuM 及 (SaM/FuM)m 詳見 6.2 節）`);
  lines.push(`       = [${res.importanceFactor.toFixed(2)} / (1.4 × ${res.alphaY.toFixed(2)})] × ${res.samFumM.toFixed(4)} × ${res.weight.toFixed(1)}`);
  lines.push(`       = ${res.Vm.toFixed(3)} tf`);

  lines.push('');
  lines.push('七、最小水平設計地震力判定（規範 2.10 節）');
  lines.push(subHr);
  lines.push(`  V  = ${res.V.toFixed(3)} tf  （地震力係數 C = ${(res.V / res.weight).toFixed(4)}）`);
  lines.push(`  V* = ${res.VStar.toFixed(3)} tf  （地震力係數 C = ${(res.VStar / res.weight).toFixed(4)}）`);
  lines.push(`  Vm = ${res.Vm.toFixed(3)} tf  （地震力係數 C = ${(res.Vm / res.weight).toFixed(4)}）`);
  lines.push('');
  lines.push(`  ★ 控制公式：${res.controllingFormula}`);
  lines.push(`  ★ 最小水平設計地震力 Vd = ${res.Vd.toFixed(3)} tf（${((res.Vd / res.weight) * 100).toFixed(2)}% W）`);

  // 八、建築物地下部分之設計水平地震力
  const bf = res.basementForce;
  lines.push('');
  lines.push('八、建築物地下部分之設計水平地震力（規範 2.12 節，公式 2-16）');
  lines.push(subHr);
  lines.push(`  檢核深度 H = ${bf.depthM.toFixed(2)} m（規範計算採計深度 H_eff = ${bf.effectiveDepthM.toFixed(2)} m${bf.cappedAt20m ? '，超過 20m 以 20m 計' : ''}）`);
  lines.push(`  深度折減因子 (1 - H/40) = 1 - ${bf.effectiveDepthM.toFixed(2)}/40 = ${bf.depthFactor.toFixed(4)}`);
  lines.push(`  8.1 設計地震水平震度 K = 0.1 × (1 - H/40) × SDS × I`);
  lines.push(`      = 0.1 × ${bf.depthFactor.toFixed(4)} × ${res.Sds.toFixed(3)} × ${res.importanceFactor.toFixed(2)} = ${bf.kDesign.toFixed(4)}`);
  lines.push(`      地下層設計水平地震力 Fb = K × Wb = ${bf.kDesign.toFixed(4)} × ${bf.basementWeight.toFixed(1)} = ${bf.forceDesign.toFixed(3)} tf`);
  lines.push(`  8.2 中小度地震水平震度 K* = [0.1 × (1 - H/40) × SDS_base × I] / ${bf.moderateDivisor}`);
  lines.push(`      = ${bf.kModerate.toFixed(4)}（Fb* = ${bf.forceModerate.toFixed(3)} tf）`);
  lines.push(`  8.3 最大考量地震水平震度 KM = 0.1 × (1 - H/40) × SMS × I`);
  lines.push(`      = ${bf.kMce.toFixed(4)}（Fb,M = ${bf.forceMce.toFixed(3)} tf）`);
  lines.push('  各深度水平震度對照表：');
  for (const row of bf.depthTable) {
    lines.push(
      `    H=${row.depthM.toFixed(1)}m (H_eff=${row.effectiveDepthM.toFixed(1)}m): K=${row.kDesign.toFixed(4)}, K*=${row.kModerate.toFixed(4)}, KM=${row.kMce.toFixed(4)}`
    );
  }

  // 九、容許層間相對側向位移角之地震力
  const df = res.driftForce;
  lines.push('');
  lines.push(`九、容許層間相對側向位移角之地震力（${df.formulaRef}）`);
  lines.push(subHr);
  lines.push(`  9.1 檢核位移用水平地震力 V = [(I × Fu) / 4.2] × (SaD/Fu)m × W`);
  lines.push(`      = [(${res.importanceFactor.toFixed(2)} × ${res.fuDbe.toFixed(3)}) / 4.2] × ${res.sadFuM.toFixed(4)} × ${res.weight.toFixed(1)}`);
  lines.push(`      = ${df.vDrift.toFixed(3)} tf（地震力係數 C_drift = ${df.cDrift.toFixed(4)}，為 Vd 之 ${(df.scaleRatioToVd * 100).toFixed(1)}%）`);
  lines.push(`  9.2 容許層間相對側向位移角上限：Δ / h ≤ ${df.allowableDriftAngle.toFixed(3)}（0.5%）`);
  lines.push(`      ※ 計算位移時應計及平移與扭轉位移；若非結構構材經試驗證明可承受較大變位而不影響生命安全時，得酌予放寬。`);
  lines.push(`  9.3 建築物之間隔檢核係數（規範 2.16.2 節）：`);
  lines.push(`      依公式(2-3)設計地震力計算位移放大倍數 1.4 × αy × Ra = ${df.inelasticAmplification.toFixed(3)}；最小鄰棟間隔係數 0.6 × 1.4 × αy × Ra = ${df.separationMultiplier.toFixed(3)}（必要時計入 P-Δ 效應）`);

  // 十、柱垂直地震力
  const vf = res.verticalForce;
  lines.push('');
  lines.push('十、柱垂直地震力（規範 2.18 節）');
  lines.push(subHr);
  lines.push(`  10.1 工址區位判定：${vf.regionNote}`);
  lines.push(`  10.2 計算公式（規範 2.18 節解說）：${vf.formulaText}`);
  lines.push(`       數值代入 = ${vf.substitutionText}`);
  lines.push(`  10.3 柱垂直地震力單位長度係數 = ${vf.columnUnitLengthCoeff.toFixed(4)}`);
  lines.push(`       ※ 柱因與地表一起上下運動，其垂直地震力為柱單位長度重量乘以上述係數。`);

  // 十二、樓層地震力豎向分配、層剪力與傾倒力矩
  const vd = res.verticalDistribution;
  lines.push('');
  lines.push('十二、地震力豎向分配、層剪力與傾倒力矩（規範 2.11 節 & 2.15 節）');
  lines.push(subHr);
  lines.push(`  12.1 地上樓層數 n = ${vd.storyCount} 層（${vd.isCustomStories ? '自訂各層高與層重' : `均勻分配，平均層高 ${(vd.totalHeight / vd.storyCount).toFixed(2)} m`}）`);
  lines.push(`  12.2 基底剪力 V_base = Vd = ${vd.baseShear.toFixed(3)} tf（C = ${vd.baseShearCoeff.toFixed(4)}）`);
  lines.push(`  12.3 頂層集中橫力 Ft = ${vd.ft.toFixed(3)} tf（${vd.ftFormulaNote}）`);
  lines.push(`  12.4 基底傾倒力矩 M0 = ${vd.baseOverturningMoment.toFixed(2)} tf·m（折減因子 τ = ${vd.baseTau.toFixed(2)}，未折減 ${vd.baseOverturningMomentUnreduced.toFixed(2)} tf·m）`);
  if (vd.ft > 0) {
    lines.push(`       ※ 規則性建築基礎不計 Ft 參考值 M0,noFt = ${vd.baseOverturningMomentNoFt.toFixed(2)} tf·m`);
  }
  lines.push(`  12.5 合力作用高度 Heff = ${vd.effectiveForceHeight.toFixed(2)} m（${(vd.effectiveForceHeightRatio * 100).toFixed(1)}% hn）`);
  lines.push('  各樓層豎向分配明細：');
  for (const s of [...vd.stories].reverse()) {
    lines.push(
      `    ${s.floorLabel.padEnd(4)} (hx=${s.elevation.toFixed(2)}m, Wx=${s.weight.toFixed(1)}tf): Fx=${s.fx.toFixed(2)}, Ft=${s.ft.toFixed(2)}, 合計=${s.totalForce.toFixed(2)}tf, 層剪力Vx=${s.storyShear.toFixed(2)}tf, τ=${s.tau.toFixed(2)}, 傾倒力矩Mx=${s.overturningMoment.toFixed(1)}tf·m`
    );
  }
  lines.push(hr);

  return lines.join('\n');
}

function makeTable(headers: string[], rows: string[][]): Table {
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const borders = { top: border, bottom: border, left: border, right: border };

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          borders,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EFF6FF' },
          children: [
            new Paragraph({
              children: [new TextRun({ text: h, bold: true, size: 20, color: '0F172A' })],
              spacing: { before: 80, after: 80 },
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (cells) =>
      new TableRow({
        children: cells.map(
          (val, idx) =>
            new TableCell({
              borders,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: val,
                      bold: idx === 0,
                      size: 19,
                      color: '1E293B',
                    }),
                  ],
                  spacing: { before: 65, after: 65 },
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...dataRows],
  });
}

function makeHeading(text: string, pageBreakBefore = false): Paragraph {
  return buildChapterHeading(text, pageBreakBefore);
}

function makeSubHeading(text: string): Paragraph {
  return buildSubHeading(text);
}

function makeBody(text: string, bold = false, color: string = ENG_COLOR.slate700): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, bold, size: 19, color, font: ENG_FONT_CJK })],
    spacing: { before: 40, after: 60, line: 300 },
  });
}

function buildFallbackSeismicSpectrumSvg(res: SpectrumResult): string {
  const W = 860;
  const H = 430;
  const x0 = 72;
  const y0 = 52;
  const pw = 748;
  const ph = 304;
  const tMax = Math.max(res.tMax || 3.0, res.usedPeriod * 1.2, 2.5);
  const maxSa = Math.max(
    ...res.saDValues,
    ...res.saMValues,
    res.SdsDamped,
    res.SmsDamped,
    0.5,
  ) * 1.15;

  const mx = (t: number) => x0 + (Math.min(t, tMax) / tMax) * pw;
  const my = (sa: number) => y0 + ph - (Math.min(sa, maxSa) / maxSa) * ph;

  const dbePath = res.tValues
    .map((t, i) => `${i === 0 ? 'M' : 'L'}${mx(t).toFixed(1)},${my(res.saDValues[i] ?? 0).toFixed(1)}`)
    .join(' ');
  const mcePath = res.tValues
    .map((t, i) => `${i === 0 ? 'M' : 'L'}${mx(t).toFixed(1)},${my(res.saMValues[i] ?? 0).toFixed(1)}`)
    .join(' ');

  const grid: string[] = [];
  for (let i = 0; i <= 5; i++) {
    const y = y0 + (ph * i) / 5;
    const v = maxSa * (1 - i / 5);
    grid.push(`<line x1="${x0}" y1="${y.toFixed(1)}" x2="${x0 + pw}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="0.9"/>`);
    grid.push(`<text x="${x0 - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#475569">${v.toFixed(2)}</text>`);
  }
  for (let i = 0; i <= 6; i++) {
    const x = x0 + (pw * i) / 6;
    const tv = (tMax * i) / 6;
    grid.push(`<line x1="${x.toFixed(1)}" y1="${y0}" x2="${x.toFixed(1)}" y2="${y0 + ph}" stroke="#F1F5F9" stroke-width="0.9"/>`);
    grid.push(`<text x="${x.toFixed(1)}" y="${y0 + ph + 18}" text-anchor="middle" font-size="10.5" fill="#475569">${tv.toFixed(1)}</text>`);
  }

  const tx = mx(res.usedPeriod);
  const yD = my(res.saDStruct);
  const yM = my(res.saMStruct);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Microsoft JhengHei, PingFang TC, Arial, sans-serif">
    <rect width="${W}" height="${H}" fill="#FFFFFF"/>
    <text x="${W / 2}" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="#0F172A">${escapeXml(res.locationLabel)} — 設計地震 (DBE) 與最大考量地震 (MCE) 水平反應譜</text>
    <text x="${W / 2}" y="42" text-anchor="middle" font-size="10.5" fill="#475569">阻尼比 ξ = ${res.dampingRatio.toFixed(1)}% (Bs=${res.bs.toFixed(2)}, B1=${res.b1.toFixed(2)}) ｜ T = ${res.usedPeriod.toFixed(3)} s</text>
    ${grid.join('')}
    <rect x="${x0}" y="${y0}" width="${pw}" height="${ph}" fill="none" stroke="#64748B" stroke-width="1.3"/>
    <path d="${mcePath}" fill="none" stroke="#D97706" stroke-width="2.4" stroke-dasharray="7,4"/>
    <path d="${dbePath}" fill="none" stroke="#0284C7" stroke-width="2.8"/>
    <line x1="${tx.toFixed(1)}" y1="${y0}" x2="${tx.toFixed(1)}" y2="${y0 + ph}" stroke="#DC2626" stroke-width="1.4" stroke-dasharray="4,3"/>
    <circle cx="${tx.toFixed(1)}" cy="${yD.toFixed(1)}" r="5" fill="#0284C7" stroke="#FFFFFF" stroke-width="1.5"/>
    <circle cx="${tx.toFixed(1)}" cy="${yM.toFixed(1)}" r="5" fill="#D97706" stroke="#FFFFFF" stroke-width="1.5"/>
    <rect x="${Math.min(x0 + pw - 210, tx + 10).toFixed(1)}" y="${Math.max(y0 + 10, yM - 16).toFixed(1)}" width="198" height="44" rx="5" fill="#FFFFFF" fill-opacity="0.92" stroke="#CBD5E1"/>
    <text x="${Math.min(x0 + pw - 202, tx + 18).toFixed(1)}" y="${Math.max(y0 + 26, yM).toFixed(1)}" font-size="10.5" font-weight="700" fill="#B45309">MCE: SaM(${res.usedPeriod.toFixed(2)}s) = ${res.saMStruct.toFixed(4)} g</text>
    <text x="${Math.min(x0 + pw - 202, tx + 18).toFixed(1)}" y="${Math.max(y0 + 44, yM + 18).toFixed(1)}" font-size="10.5" font-weight="700" fill="#0369A1">DBE: SaD(${res.usedPeriod.toFixed(2)}s) = ${res.saDStruct.toFixed(4)} g</text>
    <text x="${x0 + pw / 2}" y="${y0 + ph + 38}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#334155">結構週期 T (sec)</text>
    <text x="22" y="${y0 + ph / 2}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#334155" transform="rotate(-90 22 ${y0 + ph / 2})">譜加速度係數 Sa (g)</text>
    <g transform="translate(210, 412)">
      <line x1="0" y1="0" x2="26" y2="0" stroke="#0284C7" stroke-width="2.8"/>
      <text x="32" y="4" font-size="11" fill="#0F172A">設計地震譜 SaD(T) (DBE)</text>
      <line x1="210" y1="0" x2="236" y2="0" stroke="#D97706" stroke-width="2.4" stroke-dasharray="7,4"/>
      <text x="242" y="4" font-size="11" fill="#0F172A">最大考量譜 SaM(T) (MCE)</text>
    </g>
  </svg>`;
}

function buildFallbackStoryDistributionSvg(res: SpectrumResult): string {
  const vd = res.verticalDistribution;
  const stories = [...vd.stories].reverse();
  const W = 860;
  const H = 400;
  const maxF = Math.max(...stories.map((s) => s.totalForce), 1);
  const maxV = Math.max(vd.baseShear, 1);
  const maxM = Math.max(vd.baseOverturningMoment, 1);
  const topY = 56;
  const botY = 352;
  const rowH = (botY - topY) / Math.max(stories.length, 1);

  const drawBars = (ox: number, title: string, unit: string, color: string, vals: number[], maxVal: number) => {
    const bw = 200;
    const bars = stories
      .map((s, idx) => {
        const y = topY + idx * rowH;
        const bh = Math.max(6, Math.min(20, rowH * 0.65));
        const w = (vals[idx] / maxVal) * bw;
        return `
          <text x="${ox - 6}" y="${(y + bh * 0.8).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="600" fill="#334155">${escapeXml(s.floorLabel)}</text>
          <rect x="${ox}" y="${y.toFixed(1)}" width="${Math.max(2, w).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${color}" fill-opacity="0.82"/>
          <text x="${(ox + w + 5).toFixed(1)}" y="${(y + bh * 0.8).toFixed(1)}" font-size="9" fill="#0F172A">${vals[idx].toFixed(1)}</text>
        `;
      })
      .join('');
    return `
      <text x="${ox + bw / 2}" y="28" text-anchor="middle" font-size="12" font-weight="700" fill="#0F172A">${escapeXml(title)}</text>
      <text x="${ox + bw / 2}" y="44" text-anchor="middle" font-size="9.5" fill="#64748B">(${escapeXml(unit)})</text>
      <line x1="${ox}" y1="${topY - 4}" x2="${ox}" y2="${botY + 6}" stroke="#64748B" stroke-width="1.2"/>
      ${bars}
    `;
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Microsoft JhengHei, PingFang TC, Arial, sans-serif">
    <rect width="${W}" height="${H}" fill="#FFFFFF"/>
    ${drawBars(58, '樓層水平地震力 Fx+Ft', 'tf', '#0284C7', stories.map((s) => s.totalForce), maxF)}
    ${drawBars(344, '樓層累積剪力 Vx', 'tf', '#059669', stories.map((s) => s.storyShear), maxV)}
    ${drawBars(626, '樓層傾倒力矩 Mx', 'tf·m', '#D97706', stories.map((s) => s.overturningMoment), maxM)}
    <text x="${W / 2}" y="384" text-anchor="middle" font-size="10.5" fill="#475569">基底剪力 V_base = ${vd.baseShear.toFixed(2)} tf (${(vd.baseShearCoeff * 100).toFixed(2)}% W) ｜ 頂層集中橫力 Ft = ${vd.ft.toFixed(2)} tf ｜ 基底傾倒力矩 M0 = ${vd.baseOverturningMoment.toFixed(1)} tf·m</text>
  </svg>`;
}

/** 匯出原生 Word (.docx) 完整十二章節計算書（含工程封面、原生 Word 方程式推導與高解析反應譜／樓層分佈圖） */
export async function exportDocxCalculationBook(
  projectName: string,
  res: SpectrumResult,
  chartPngBytes?: Uint8Array | null,
  storyChartPngBytes?: Uint8Array | null,
  appVersion: string = APP_VERSION
): Promise<void> {
  const dateStr = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const titleName = projectName || `${res.locationLabel} 耐震設計計算書`;
  const sadDer = deriveSaFormula('DBE', res);
  const samDer = deriveSaFormula('MCE', res);
  const fuDbeDer = deriveFuFormula('DBE', res);
  const fuMceDer = deriveFuFormula('MCE', res);
  const vStarDivisor = res.isTaipei ? '3.5' : '4.2';

  // Ensure both high-DPI engineering charts are always embedded (using live capture or vector SVG fallback)
  const spectrumAsset =
    chartPngBytes && chartPngBytes.length > 0
      ? { bytes: chartPngBytes, width: 556, height: 298 }
      : await svgStringToHiResPng(buildFallbackSeismicSpectrumSvg(res), {
          title: '圖 1：設計地震 (DBE) 與最大考量地震 (MCE) 水平反應譜圖',
          logicalWidth: 860,
          logicalHeight: 430,
          displayWidth: 556,
          scale: 3,
          backgroundColor: '#FFFFFF',
        });

  const storyAsset =
    storyChartPngBytes && storyChartPngBytes.length > 0
      ? { bytes: storyChartPngBytes, width: 556, height: 274 }
      : await svgStringToHiResPng(buildFallbackStoryDistributionSvg(res), {
          title: '圖 2：地震力豎向分配、樓層剪力與傾倒力矩分佈圖',
          logicalWidth: 860,
          logicalHeight: 400,
          displayWidth: 556,
          scale: 3,
          backgroundColor: '#FFFFFF',
        });

  const vd = res.verticalDistribution;
  const bf = res.basementForce;
  const df = res.driftForce;
  const vf = res.verticalForce;

  const children: Array<Paragraph | Table> = [
    ...buildEngineeringCoverPage({
      classificationBadge: 'SEISMIC DESIGN CALCULATION BOOK · 建築物耐震設計計算書',
      documentCode: `SEIS-${res.isTaipei ? 'TP' : 'TW'}-${res.buildingClass}`,
      projectName: titleName,
      title: '建築物耐震設計反應譜及設計地震力計算報告書',
      subtitle: 'Taiwan Building Seismic Design Response Spectrum & Equivalent Static Lateral Force Calculation Book',
      designCode: '內政部建築物耐震設計規範及解說（民國 113 年版）§2.2 ~ §2.18',
      overallStatus: res.heightExceedsLimit ? 'NG' : 'PASS',
      overallStatusText: res.heightExceedsLimit
        ? '⚠ 建物高度超出所選結構系統規範限高，請檢討結構系統'
        : `✓ 完成 12 章節耐震參數與設計地震力檢核（控制公式：${res.controllingFormula}）`,
      dateStr,
      kpis: [
        {
          label: '最小水平設計地震力 Vd',
          value: `${res.Vd.toFixed(2)} tf`,
          subtext: `Vd / W = ${((res.Vd / res.weight) * 100).toFixed(2)}% W (${res.controllingKey})`,
          tone: 'sky',
        },
        {
          label: '短週期譜加速度 SDS / SMS',
          value: `${res.Sds.toFixed(3)} / ${res.Sms.toFixed(3)} g`,
          subtext: `阻尼修正後 SDS/Bs = ${res.SdsDamped.toFixed(3)} g`,
          tone: 'navy',
        },
        {
          label: '基本週期 T 與 SaD(T)',
          value: `${res.usedPeriod.toFixed(3)} s`,
          subtext: `SaD = ${res.saDStruct.toFixed(4)} g ｜ Fu = ${res.fuDbe.toFixed(3)}`,
          tone: 'pass',
        },
        {
          label: '基底傾倒力矩 M0',
          value: `${vd.baseOverturningMoment.toFixed(1)} tf·m`,
          subtext: `地上 ${vd.storyCount} 層 ｜ Ft = ${vd.ft.toFixed(2)} tf`,
          tone: res.heightExceedsLimit ? 'fail' : 'navy',
        },
      ],
      metadata: [
        { label: '工址位置', value: res.locationLabel },
        { label: '地盤分類／分區', value: res.isTaipei ? `${res.taipeiZoneLabel}` : res.soilLabel },
        { label: '建物高度與樓層', value: `hn = ${res.buildingHeight.toFixed(2)} m（地上 ${vd.storyCount} 層）` },
        { label: '建築物總重量 W', value: `${res.weight.toFixed(1)} tf（用途係數 I = ${res.importanceFactor.toFixed(2)}）` },
        { label: '結構系統與韌性', value: `${res.structuralSystemLabel} (R=${res.R.toFixed(1)}, Ra=${res.Ra.toFixed(2)})` },
        { label: '阻尼比與軟體版本', value: `ξ = ${res.dampingRatio.toFixed(1)}% (Bs=${res.bs.toFixed(2)}, B1=${res.b1.toFixed(2)}) ｜ ${appVersion}` },
      ],
      chapters: [
        { no: 'CH 01–04', title: '工址地震參數、放大係數與 DBE／MCE 反應譜', detail: '震區係數、近斷層效應、Fa/Fv 及轉角週期 T0' },
        { no: 'CH 05–07', title: '結構週期、折減係數與三項設計地震力推導', detail: 'SaD/SaM、Fu/FuM、V / V* / Vm 方程式與控制值 Vd' },
        { no: 'CH 08–10', title: '地下水平力、層間位移角與柱垂直地震力', detail: '規範 §2.12 水平震度 K、§2.16 V_drift 與 §2.18 垂直地震力' },
        { no: 'CH 11–12', title: '設計反應譜圖、地震力豎向分配與傾倒力矩', detail: '高解析 DBE/MCE 反應譜與樓層 Fx/Vx/Mx 豎向分佈' },
      ],
      figures: ['圖 1：設計地震 (DBE) 與最大考量地震 (MCE) 水平反應譜圖', '圖 2：地震力豎向分配、層剪力與傾倒力矩分佈圖'],
    }),

    // 一、工址資訊
    makeHeading('一、工址資訊'),
    makeTable(
      ['項目', '參數內容'],
      [
        ['工址位置', res.locationLabel],
        ['地盤分類', res.soilLabel],
        ...(!res.isTaipei
          ? [
              ['震區短週期譜加速度係數 SsD（基準 / 採用）', `${res.baseSsD.toFixed(3)} / ${res.ssD.toFixed(3)}`],
              ['震區一秒週期譜加速度係數 S1D（基準 / 採用）', `${res.baseS1D.toFixed(3)} / ${res.s1D.toFixed(3)}`],
              ['震區短週期最大考量係數 SsM（基準 / 採用）', `${res.baseSsM.toFixed(3)} / ${res.ssM.toFixed(3)}`],
              ['震區一秒週期最大考量係數 S1M（基準 / 採用）', `${res.baseS1M.toFixed(3)} / ${res.s1M.toFixed(3)}`],
            ]
          : [['台北盆地微分區', `${res.taipeiZoneLabel}（規範表 2-6(c)）`]]),
        ['有效阻尼比 ξ', `${res.dampingRatio.toFixed(1)}%`],
        ['阻尼修正係數 Bs / B1（表 3-1）', `Bs = ${res.bs.toFixed(2)}，B1 = ${res.b1.toFixed(2)}`],
      ]
    ),
  ];

  if (res.nearFaultActive && res.faultDetails.length > 0) {
    children.push(
      makeSubHeading('近斷層效應明細（規範表 2-3-1 至 2-3-4）'),
      makeTable(
        ['活動斷層名稱', '距離 (km)', 'SsD', 'S1D', 'SsM', 'S1M', 'SDS', 'T0D (s)'],
        res.faultDetails.map((fd) => [
          fd.name,
          Number.isInteger(fd.distanceKm)
            ? fd.distanceKm.toFixed(1)
            : String(Number(fd.distanceKm.toFixed(4))),
          fd.SSD.toFixed(3),
          fd.S1D.toFixed(3),
          fd.SSM.toFixed(3),
          fd.S1M.toFixed(3),
          fd.Sds.toFixed(3),
          fd.T0Damped.toFixed(3),
        ])
      )
    );
  }

  // 二、工址放大係數
  children.push(makeHeading('二、工址放大係數計算（依規範表 2-4）'));
  if (res.isTaipei) {
    children.push(
      makeBody(`${res.taipeiZoneLabel} 依規範表 2-6(c) 直接給定 SDS = 0.60、SMS = 0.80 及轉角週期 T0，無需計算工址放大係數 Fa 與 Fv。`)
    );
  } else {
    children.push(
      makeTable(
        ['地震水準', '短週期放大係數 Fa', '一秒週期放大係數 Fv', '備註'],
        [
          ['設計地震 (DBE)', res.faD?.toFixed(2) ?? 'N/A', res.fvD?.toFixed(2) ?? 'N/A', `SsD=${res.ssD.toFixed(3)}, S1D=${res.s1D.toFixed(3)}`],
          ['最大考量地震 (MCE)', res.faM?.toFixed(2) ?? 'N/A', res.fvM?.toFixed(2) ?? 'N/A', `SsM=${res.ssM.toFixed(3)}, S1M=${res.s1M.toFixed(3)}`],
        ]
      )
    );
  }

  // 三 & 四、DBE 與 MCE 反應譜參數
  children.push(
    makeHeading('三、設計地震 (DBE) 與四、最大考量地震 (MCE) 反應譜參數'),
    makeTable(
      ['參數名稱', '設計地震 (DBE)', '最大考量地震 (MCE)'],
      [
        ['短週期譜加速度係數', `SDS = ${res.Sds.toFixed(3)} g`, `SMS = ${res.Sms.toFixed(3)} g`],
        ['阻尼修正後短週期係數', `SDS/Bs = ${res.SdsDamped.toFixed(3)} g`, `SMS/Bs = ${res.SmsDamped.toFixed(3)} g`],
        ['一秒週期譜加速度係數', `SD1 = ${res.Sd1.toFixed(3)} g`, `SM1 = ${res.Sm1.toFixed(3)} g`],
        ['原始轉換週期 T0', `${res.T0.toFixed(3)} sec`, `${res.T0Mce.toFixed(3)} sec`],
        ['阻尼修正轉換週期 T0_damped', `${res.T0Damped.toFixed(3)} sec`, `${res.T0MceDamped.toFixed(3)} sec`],
        ['較短週期轉折點 0.2T0', `${res.tsD.toFixed(3)} sec`, `${res.tsM.toFixed(3)} sec`],
        ['較長週期轉折點 2.5T0', `${res.tlD.toFixed(3)} sec`, `${res.tlM.toFixed(3)} sec`],
      ]
    )
  );

  // 五、建築物用途與結構參數
  children.push(
    makeHeading('五、建築物用途與結構參數'),
    makeTable(
      ['結構參數', '數值', '規範依據 / 備註'],
      [
        ['建築物高度 hn', `${res.buildingHeight.toFixed(2)} m`, res.heightLimit === null ? '無高度限制' : `結構系統限高 ${res.heightLimit} m${res.heightExceedsLimit ? '（超出限制！）' : ''}`],
        ['基本振動週期經驗公式', `${res.empiricalPeriod.toFixed(3)} sec`, PERIOD_METHOD_LABELS[res.periodMethod]],
        ['採用分析週期 T_struct', `${res.usedPeriod.toFixed(3)} sec`, `${res.isCustomPeriod ? '自訂週期' : '經驗公式'}（上限 1.4T = ${res.maxAllowedPeriod.toFixed(3)}s）`],
        ['建築物用途類別 / 用途係數 I', `${res.buildingClass} / I = ${res.importanceFactor.toFixed(2)}`, '規範 2.8 節'],
        ['起始降伏地震力放大倍數 αy', `${res.alphaY.toFixed(2)}`, '規範 2.2 節'],
        ['結構系統', res.structuralSystemLabel, '規範表 1-3'],
        ['韌性容量 R / 容許韌性容量 Ra', `R = ${res.R.toFixed(2)} / Ra = ${res.Ra.toFixed(3)}`, res.isTaipei ? '公式 2-11：Ra=1+(R-1)/2.0' : '公式 2-10：Ra=1+(R-1)/1.5'],
        ['建築物總重量 W', `${res.weight.toFixed(1)} tf`, '靜載重計算基準'],
      ]
    )
  );

  // 六、設計地震力詳細推導 (Native Word OMML Formula Derivation Cards)
  children.push(
    makeHeading('六、設計地震力詳細公式推導（依規範 2.2 節與 2.10 節）', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.1',
      title: `設計地震譜加速度 SaD(T) — ${sadDer.zoneLabel}`,
      codeRef: '耐震規範 §2.5 / §3.3',
      eqNo: '(6-1)',
      formula: sadDer.formulaExpr,
      substitution: sadDer.steps.join('\n'),
      result: sadDer.resultLine,
    }),
    buildSpacerParagraph(80),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.2',
      title: `最大考量譜加速度 SaM(T) — ${samDer.zoneLabel}`,
      codeRef: '耐震規範 §2.10.2',
      eqNo: '(6-2)',
      formula: samDer.formulaExpr,
      substitution: samDer.steps.join('\n'),
      result: samDer.resultLine,
      note: `台灣耐震設計規範無獨立中小度反應譜，中小度地震力 V* 係直接採用設計地震譜 SaD${res.nearFaultActive ? ',base（不含近斷層放大）' : ''}(T) 依 §2.10.1 計算。`,
    }),
    buildSpacerParagraph(80),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.3',
      title: `結構系統地震力折減係數 Fu (DBE) 與 FuM (MCE)`,
      codeRef: '耐震規範 公式 (2-12)',
      eqNo: '(6-3)',
      formula: `\\text{DBE: } ${fuDbeDer.formulaExpr}\n\\text{MCE: } ${fuMceDer.formulaExpr}`,
      substitution: `${fuDbeDer.steps.join(' ; ')}\n${fuMceDer.steps.join(' ; ')}`,
      result: `${fuDbeDer.resultLine} ｜ ${fuMceDer.resultLine}（Ra = ${res.Ra.toFixed(3)}, R = ${res.R.toFixed(2)}）`,
    }),
    buildSpacerParagraph(80),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.4',
      title: '修正譜加速度與折減係數比值 (SaD/Fu)m 與 (SaM/FuM)m',
      codeRef: '耐震規範 公式 (2-2)',
      eqNo: '(6-4)',
      formula: '\\left(\\frac{S_{aD}}{F_{u}}\\right)_{m} = f\\!\\left(\\frac{S_{aD}}{F_{u}}\\right), \\quad \\left(\\frac{S_{aM}}{F_{uM}}\\right)_{m} = f\\!\\left(\\frac{S_{aM}}{F_{uM}}\\right)',
      substitution: `\\frac{S_{aD}}{F_{u}} = \\frac{${res.saDStruct.toFixed(4)}}{${res.fuDbe.toFixed(3)}} = ${res.sadFuRatio.toFixed(4)}, \\quad \\frac{S_{aM}}{F_{uM}} = \\frac{${res.saMStruct.toFixed(4)}}{${res.fuMce.toFixed(3)}} = ${res.samFumRatio.toFixed(4)}`,
      result: `${describeRatioModification(res.sadFuRatio, res.sadFuM, 'SaD/Fu')} ｜ ${describeRatioModification(res.samFumRatio, res.samFumM, 'SaM/FuM')}`,
    }),
    buildSpacerParagraph(80),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.5',
      title: '項目一：避免設計地震無法修復之設計地震力 V',
      codeRef: '耐震規範 公式 (2-1)',
      eqNo: '(6-5)',
      formula: 'V = \\frac{I}{1.4 \\alpha_{y}} \\left(\\frac{S_{aD}}{F_{u}}\\right)_{m} W',
      substitution: `V = \\frac{${res.importanceFactor.toFixed(2)}}{1.4 \\times ${res.alphaY.toFixed(2)}} \\times ${res.sadFuM.toFixed(4)} \\times ${res.weight.toFixed(1)} = ${res.V.toFixed(3)}\\text{ tf}`,
      result: `V = ${res.V.toFixed(3)} tf（${((res.V / res.weight) * 100).toFixed(2)}% W）${res.controllingKey === 'V' ? '  ★ 控制值' : ''}`,
    }),
    buildSpacerParagraph(80),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.6',
      title: '項目二：避免中小度地震降伏之設計地震力 V*',
      codeRef: res.isTaipei ? '耐震規範 公式 (2-16b)' : '耐震規範 公式 (2-16a)',
      eqNo: '(6-6)',
      formula: `V^{*} = \\frac{I F_{u}}{${vStarDivisor} \\alpha_{y}} \\left(\\frac{S_{aD}}{F_{u}}\\right)_{m,base} W`,
      substitution: `V^{*} = \\frac{${res.importanceFactor.toFixed(2)} \\times ${res.fuDbe.toFixed(3)}}{${vStarDivisor} \\times ${res.alphaY.toFixed(2)}} \\times ${res.baseSadFuM.toFixed(4)} \\times ${res.weight.toFixed(1)} = ${res.VStar.toFixed(3)}\\text{ tf}`,
      result: `V* = ${res.VStar.toFixed(3)} tf（${((res.VStar / res.weight) * 100).toFixed(2)}% W）${res.controllingKey === 'V_star' ? '  ★ 控制值' : ''}`,
      note: res.nearFaultActive ? `中小度地震不計近斷層效應，採基準 SaD_base(T) = ${res.baseSaDStruct.toFixed(4)} g。` : undefined,
    }),
    buildSpacerParagraph(80),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 6.7',
      title: '項目三：避免最大考量地震崩塌之設計地震力 Vm',
      codeRef: '耐震規範 公式 (2-16c)',
      eqNo: '(6-7)',
      formula: 'V_{m} = \\frac{I}{1.4 \\alpha_{y}} \\left(\\frac{S_{aM}}{F_{uM}}\\right)_{m} W',
      substitution: `V_{m} = \\frac{${res.importanceFactor.toFixed(2)}}{1.4 \\times ${res.alphaY.toFixed(2)}} \\times ${res.samFumM.toFixed(4)} \\times ${res.weight.toFixed(1)} = ${res.Vm.toFixed(3)}\\text{ tf}`,
      result: `Vm = ${res.Vm.toFixed(3)} tf（${((res.Vm / res.weight) * 100).toFixed(2)}% W）${res.controllingKey === 'Vm' ? '  ★ 控制值' : ''}`,
    }),

    // 七、最小水平設計地震力判定
    makeHeading('七、最小水平設計地震力判定（規範 2.10 節）'),
    makeTable(
      ['設計地震力檢核項目', '計算值 (tf)', '地震力係數 (V/W)', '判定結果'],
      [
        ['避免設計地震無法修復 V', res.V.toFixed(3), (res.V / res.weight).toFixed(4), res.controllingKey === 'V' ? '★ 控制值' : '—'],
        ['避免中小度地震降伏 V*', res.VStar.toFixed(3), (res.VStar / res.weight).toFixed(4), res.controllingKey === 'V_star' ? '★ 控制值' : '—'],
        ['避免最大考量地震崩塌 Vm', res.Vm.toFixed(3), (res.Vm / res.weight).toFixed(4), res.controllingKey === 'Vm' ? '★ 控制值' : '—'],
      ]
    ),
    new Paragraph({
      children: [
        new TextRun({
          text: `★ 最小水平設計地震力 Vd = max(V, V*, Vm) = ${res.Vd.toFixed(3)} tf（${((res.Vd / res.weight) * 100).toFixed(2)}% W），控制公式：${res.controllingFormula}`,
          bold: true,
          size: 21,
          color: ENG_COLOR.fail,
          font: ENG_FONT_CJK,
        }),
      ],
      spacing: { before: 140, after: 180 },
    }),

    // 八、建築物地下部分之設計水平地震力（規範 2.12 節）
    makeHeading('八、建築物地下部分之設計水平地震力（規範 2.12 節）'),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 8.1',
      title: '地下部分設計水平震度 K 與地震力 Fb',
      codeRef: '耐震規範 §2.12 公式 (2-16)',
      eqNo: '(8-1)',
      formula: 'K = 0.1 \\left(1 - \\frac{H_{eff}}{40}\\right) S_{DS} I, \\quad F_{b} = K \\cdot W_{b}',
      substitution: `K = 0.1 \\times \\left(1 - \\frac{${bf.effectiveDepthM.toFixed(1)}}{40}\\right) \\times ${res.Sds.toFixed(3)} \\times ${res.importanceFactor.toFixed(2)} = ${bf.kDesign.toFixed(4)}, \\quad F_{b} = ${bf.kDesign.toFixed(4)} \\times ${bf.basementWeight.toFixed(1)} = ${bf.forceDesign.toFixed(3)}\\text{ tf}`,
      result: `設計地震 K = ${bf.kDesign.toFixed(4)} (Fb = ${bf.forceDesign.toFixed(3)} tf) ｜ 中小度 K* = ${bf.kModerate.toFixed(4)} ｜ 最大考量 KM = ${bf.kMce.toFixed(4)}`,
    }),
    buildSpacerParagraph(100),
    makeSubHeading('不同地下深度之水平震度對照表'),
    makeTable(
      ['計算深度 H (m)', '採計深度 H_eff (m)', '深度係數 (1 - H/40)', '設計地震 K', '中小度地震 K*', '最大考量地震 KM'],
      bf.depthTable.map((row) => [
        row.depthM.toFixed(1),
        row.effectiveDepthM.toFixed(1),
        row.depthFactor.toFixed(4),
        row.kDesign.toFixed(4),
        row.kModerate.toFixed(4),
        row.kMce.toFixed(4),
      ])
    ),

    // 九、容許層間相對側向位移角之地震力（規範 2.16 節）
    makeHeading('九、容許層間相對側向位移角之地震力（規範 2.16 節）'),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 9.1',
      title: '層間相對側向位移角檢核用地震力 V_drift 與位移放大係數',
      codeRef: df.formulaRef,
      eqNo: '(9-1)',
      formula: 'V_{drift} = \\frac{I F_{u}}{4.2} \\left(\\frac{S_{aD}}{F_{u}}\\right)_{m} W, \\quad \\Delta_{limit} \\le 0.005 h_{story}',
      substitution: `V_{drift} = ${df.vDrift.toFixed(3)}\\text{ tf}\\; (C_{drift} = ${df.cDrift.toFixed(4)}), \\quad \\frac{V_{drift}}{V_{d}} = ${df.scaleRatioToVd.toFixed(4)}`,
      result: `位移放大倍數 1.4 αy Ra = ${df.inelasticAmplification.toFixed(3)} ｜ 建築物間隔係數 0.6×1.4 αy Ra = ${df.separationMultiplier.toFixed(3)}`,
    }),

    // 十、柱垂直地震力（規範 2.18 節）
    makeHeading('十、柱垂直地震力（規範 2.18 節）'),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 10.1',
      title: `柱垂直地震力單位長度係數（${vf.siteCategoryLabel}）`,
      codeRef: '耐震規範 §2.18 解說',
      eqNo: '(10-1)',
      formula: vf.isNearFaultZone ? 'C_{v} = \\frac{0.80 S_{DS} I}{3 \\alpha_{y}}' : 'C_{v} = \\frac{0.40 S_{DS} I}{2 \\alpha_{y}}',
      substitution: vf.substitutionText,
      result: `柱垂直地震力單位長度係數 = ${vf.columnUnitLengthCoeff.toFixed(4)}（垂直／水平比值 ${vf.ratioLabel}）`,
      note: vf.regionNote,
    }),

    // 十一、設計反應譜圖
    makeHeading('十一、設計反應譜圖（設計地震 DBE 與最大考量地震 MCE）', true),
    ...buildEngineeringFigureFrame(
      spectrumAsset,
      `圖 1：${res.locationLabel} 設計地震 (DBE) 與最大考量地震 (MCE) 水平反應譜圖`,
      `有效阻尼比 ξ = ${res.dampingRatio.toFixed(1)}% ｜ 結構週期 T = ${res.usedPeriod.toFixed(3)} s ｜ SaD = ${res.saDStruct.toFixed(4)} g ｜ SaM = ${res.saMStruct.toFixed(4)} g`,
    ),

    // 十二、地震力豎向分配、層剪力與傾倒力矩（規範 2.11 節 & 2.15 節）
    makeHeading('十二、地震力豎向分配、層剪力與傾倒力矩（規範 2.11 節 & 2.15 節）'),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 12.1',
      title: '頂層集中橫力 Ft、樓層分配橫力 Fx 與基底傾倒力矩 M0',
      codeRef: '耐震規範 公式 (2-17), (2-18), (2-21)',
      eqNo: '(12-1)',
      formula: 'F_{t} = 0.07 T V \\le 0.25 V, \\quad F_{x} = \\frac{(V - F_{t}) W_{x} h_{x}}{\\sum_{i=1}^{n} W_{i} h_{i}}, \\quad M_{x} = \\tau \\sum_{i=x}^{n} F_{i}(h_{i} - h_{x})',
      substitution: `V_{base} = ${vd.baseShear.toFixed(2)}\\text{ tf}, \\quad F_{t} = ${vd.ft.toFixed(2)}\\text{ tf}, \\quad \\sum W_{i} h_{i} = ${vd.sumWh.toFixed(1)}\\text{ tf}\\cdot\\text{m}`,
      result: `基底傾倒力矩 M0 = ${vd.baseOverturningMoment.toFixed(2)} tf·m（表 2-8 折減因子 τ = ${vd.baseTau.toFixed(2)}，未折減 ${vd.baseOverturningMomentUnreduced.toFixed(2)} tf·m）`,
      note: vd.ftFormulaNote,
    }),
    buildSpacerParagraph(100),
    ...buildEngineeringFigureFrame(
      storyAsset,
      `圖 2：地上 ${vd.storyCount} 層水平地震力 (Fx+Ft)、樓層剪力 (Vx) 與傾倒力矩 (Mx) 豎向分佈圖`,
      `基底剪力 V_base = ${vd.baseShear.toFixed(2)} tf (${(vd.baseShearCoeff * 100).toFixed(2)}% W) ｜ 有效作用高度 H_eff = ${vd.effectiveForceHeight.toFixed(2)} m`,
    ),
    makeTable(
      ['樓層', 'hx (m)', 'Wx (tf)', 'Fx (tf)', 'Ft (tf)', '合計橫力', '層剪力 Vx', 'τ', '傾倒力矩 Mx'],
      [
        ...[...vd.stories].reverse().map((s) => [
          `${s.floorLabel} (${s.storyLabel})`,
          s.elevation.toFixed(2),
          s.weight.toFixed(1),
          s.fx.toFixed(2),
          s.ft > 0 ? s.ft.toFixed(2) : '—',
          s.totalForce.toFixed(2),
          s.storyShear.toFixed(2),
          s.tau.toFixed(2),
          s.overturningMoment.toFixed(1),
        ]),
        [
          '1F 基底 (GL)',
          '0.00',
          vd.totalWeight.toFixed(1),
          vd.distributedForceTotal.toFixed(2),
          vd.ft.toFixed(2),
          vd.baseShear.toFixed(2),
          vd.baseShear.toFixed(2),
          vd.baseTau.toFixed(2),
          vd.baseOverturningMoment.toFixed(1),
        ],
      ]
    ),
  );

  const doc = new Document({
    creator: '結構工程計算平台 — 耐震反應譜模組',
    title: titleName,
    description: '建築物耐震設計反應譜及設計地震力計算報告書',
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 1020, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `耐震設計計算書 — ${titleName}`,
            `${res.locationLabel} ｜ Vd = ${res.Vd.toFixed(2)} tf`,
          ),
        },
        footers: {
          default: buildEngineeringFooter(`建築物耐震設計規範（113 年版）｜ ${dateStr} ｜ ${appVersion}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeFile = titleName.replace(/[\\/:*?"<>|]/g, '_');
  downloadBlob(blob, `${safeFile}_計算書.docx`);
}
