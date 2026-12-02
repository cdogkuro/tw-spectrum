import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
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
    `    [中小度地震] SaD*(T) = SaD${res.nearFaultActive ? ',base' : ''}(T) / ${res.moderateDivisor} = ${res.baseSaDStruct.toFixed(4)} / ${res.moderateDivisor} = ${res.saDModerateStruct.toFixed(4)} g（SDS* = ${res.SdsModerate.toFixed(4)} g${res.nearFaultActive ? '，依規範 2.10.1 節不計近斷層放大' : ''}）`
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
  const vStarFormula = res.isTaipei ? '公式 2-13b, 台北盆地' : '公式 2-13a, 一般工址';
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
  lines.push(`  6.6 計算項目三：避免最大考量地震崩塌之設計地震力 Vm（公式 2-13c）`);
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
  lines.push(`  9.1 檢核位移用水平地震力 V_drift = [(I × Fu) / ${df.divisor}] × (SaD/Fu)m_base × W = αy × V*`);
  lines.push(`      = [(${res.importanceFactor.toFixed(2)} × ${res.fuDbe.toFixed(3)}) / ${df.divisor}] × ${res.baseSadFuM.toFixed(4)} × ${res.weight.toFixed(1)}`);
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

function makeHeading(text: string): Paragraph {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 120 },
  });
}

function makeSubHeading(text: string): Paragraph {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 180, after: 80 },
  });
}

function makeBody(text: string, bold = false, color = '1E293B'): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text, bold, size: 20, color })],
    spacing: { before: 40, after: 60 },
  });
}

/** 匯出原生 Word (.docx) 完整十二章節計算書（含高解析度反應譜圖與樓層地震力分佈圖） */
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

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: '建築物耐震設計反應譜及設計地震力計算報告書',
          bold: true,
          size: 32,
          color: '0F172A',
        }),
      ],
      spacing: { after: 120 },
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `專案名稱：${titleName}　｜　計算日期：${dateStr}　｜　系統版本：${appVersion}`,
          size: 20,
          color: '475569',
        }),
      ],
      spacing: { after: 240 },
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

  // 三 & 四、DBE、MCE 與中小度地震反應譜參數
  children.push(
    makeHeading('三、設計地震 (DBE)、四、最大考量地震 (MCE) 與中小度地震反應譜參數'),
    makeTable(
      ['參數名稱', '設計地震 (DBE)', '最大考量地震 (MCE)', `中小度地震 (SaD*, /${res.moderateDivisor})`],
      [
        [
          '短週期譜加速度係數',
          `SDS = ${res.Sds.toFixed(3)} g`,
          `SMS = ${res.Sms.toFixed(3)} g`,
          `SDS* = ${res.SdsModerate.toFixed(4)} g`,
        ],
        [
          '阻尼修正後短週期係數',
          `SDS/Bs = ${res.SdsDamped.toFixed(3)} g`,
          `SMS/Bs = ${res.SmsDamped.toFixed(3)} g`,
          `SDS*/Bs = ${res.SdsModerateDamped.toFixed(4)} g`,
        ],
        [
          '一秒週期譜加速度係數',
          `SD1 = ${res.Sd1.toFixed(3)} g`,
          `SM1 = ${res.Sm1.toFixed(3)} g`,
          `SD1* = ${res.Sd1Moderate.toFixed(4)} g`,
        ],
        [
          '原始轉換週期 T0',
          `${res.T0.toFixed(3)} sec`,
          `${res.T0Mce.toFixed(3)} sec`,
          `${res.T0Moderate.toFixed(3)} sec`,
        ],
        [
          '阻尼修正轉換週期 T0_damped',
          `${res.T0Damped.toFixed(3)} sec`,
          `${res.T0MceDamped.toFixed(3)} sec`,
          `${res.T0ModerateDamped.toFixed(3)} sec`,
        ],
        [
          '較短週期轉折點 0.2T0',
          `${res.tsD.toFixed(3)} sec`,
          `${res.tsM.toFixed(3)} sec`,
          `${res.tsModerate.toFixed(3)} sec`,
        ],
        [
          '較長週期轉折點 2.5T0',
          `${res.tlD.toFixed(3)} sec`,
          `${res.tlM.toFixed(3)} sec`,
          `${res.tlModerate.toFixed(3)} sec`,
        ],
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

  // 六、設計地震力詳細推導
  const vStarDivisor = res.isTaipei ? '3.5' : '4.2';
  children.push(
    makeHeading('六、設計地震力計算（依規範 2.2 節與 2.10 節）'),
    makeSubHeading('6.1 設計譜加速度 SaD(T) 與最大考量譜加速度 SaM(T)'),
    makeBody(`[DBE] ${sadDer.zoneLabel}`),
    makeBody(`公式：${sadDer.formulaExpr}`),
    ...sadDer.steps.map((s) => makeBody(`　　${s}`)),
    makeBody(sadDer.resultLine, true, '1D4ED8'),
    makeBody(`[MCE] ${samDer.zoneLabel}`),
    makeBody(`公式：${samDer.formulaExpr}`),
    ...samDer.steps.map((s) => makeBody(`　　${s}`)),
    makeBody(samDer.resultLine, true, 'B45309'),
    makeBody(
      `[中小度地震] SaD*(T) = SaD${res.nearFaultActive ? ',base' : ''}(T) / ${res.moderateDivisor} = ${res.baseSaDStruct.toFixed(4)} / ${res.moderateDivisor} = ${res.saDModerateStruct.toFixed(4)} g${res.nearFaultActive ? '（依規範 2.10.1 節不計近斷層放大）' : ''}`,
      true,
      '047857'
    ),

    makeSubHeading('6.2 結構系統地震力折減係數 Fu(DBE)／FuM(MCE) 與最大考量修正比值 (SaM/FuM)m'),
    makeBody(`[DBE] ${fuDbeDer.zoneLabel}（採用 Ra = ${res.Ra.toFixed(3)}，公式 2-12）`),
    makeBody(`公式：${fuDbeDer.formulaExpr}`),
    ...fuDbeDer.steps.map((s) => makeBody(`　　${s}`)),
    makeBody(fuDbeDer.resultLine, true, '1D4ED8'),
    makeBody(`[MCE] ${fuMceDer.zoneLabel}（採用 R = ${res.R.toFixed(2)}，公式 2-12 以 R 取代 Ra）`),
    makeBody(`公式：${fuMceDer.formulaExpr}`),
    ...fuMceDer.steps.map((s) => makeBody(`　　${s}`)),
    makeBody(fuMceDer.resultLine, true, 'B45309'),
    makeBody(`SaM / FuM = ${res.saMStruct.toFixed(4)} / ${res.fuMce.toFixed(3)} = ${res.samFumRatio.toFixed(4)}`),
    makeBody(describeRatioModification(res.samFumRatio, res.samFumM, 'SaM/FuM'), true, 'B45309'),

    makeSubHeading('6.3 修正 (SaD/Fu)m 比值（公式 2-2）'),
    makeBody(`SaD / Fu = ${res.saDStruct.toFixed(4)} / ${res.fuDbe.toFixed(3)} = ${res.sadFuRatio.toFixed(4)}`),
    makeBody(describeRatioModification(res.sadFuRatio, res.sadFuM, 'SaD/Fu'), true),

    makeSubHeading('6.4 計算項目一：避免設計地震無法修復之設計地震力 V（公式 2-1）'),
    makeBody(`V = [I / (1.4 × αy)] × (SaD/Fu)m × W = [${res.importanceFactor.toFixed(2)} / (1.4 × ${res.alphaY.toFixed(2)})] × ${res.sadFuM.toFixed(4)} × ${res.weight.toFixed(1)} = ${res.V.toFixed(3)} tf`, true),

    makeSubHeading(`6.5 計算項目二：避免中小度地震降伏之設計地震力 V*（${res.isTaipei ? '公式 2-13b' : '公式 2-13a'}）`),
    ...(res.nearFaultActive
      ? [makeBody(`※ 中小度地震不計近斷層效應，採基準 SaD_base(T) = ${res.baseSaDStruct.toFixed(4)} g，基準 (SaD/Fu)m = ${res.baseSadFuM.toFixed(4)}`)]
      : []),
    makeBody(`V* = [(I × Fu) / (${vStarDivisor} × αy)] × (SaD/Fu)m_base × W = ${res.VStar.toFixed(3)} tf`, true),

    makeSubHeading('6.6 計算項目三：避免最大考量地震崩塌之設計地震力 Vm（公式 2-13c）'),
    makeBody(`Vm = [I / (1.4 × αy)] × (SaM/FuM)m × W = [${res.importanceFactor.toFixed(2)} / (1.4 × ${res.alphaY.toFixed(2)})] × ${res.samFumM.toFixed(4)} × ${res.weight.toFixed(1)} = ${res.Vm.toFixed(3)} tf`, true),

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
          text: `★ 最小水平設計地震力 Vd = ${res.Vd.toFixed(3)} tf（${((res.Vd / res.weight) * 100).toFixed(2)}% W），控制公式：${res.controllingFormula}`,
          bold: true,
          size: 22,
          color: 'B91C1C',
        }),
      ],
      spacing: { before: 160, after: 200 },
    })
  );

  // 八、建築物地下部分之設計水平地震力（規範 2.12 節）
  const bf = res.basementForce;
  children.push(
    makeHeading('八、建築物地下部分之設計水平地震力（規範 2.12 節）'),
    makeBody(
      `依規範公式 (2-16)，地下各層設計水平地震力為該層靜載重乘以水平震度 K ≥ 0.1 × (1 - H/40) × SDS × I（深度 H 超過 20m 時以 20m 計）。`
    ),
    makeTable(
      ['地下檢核項目', '水平震度係數', `對應水平力 (Wb = ${bf.basementWeight.toFixed(1)} tf)`, '計算公式 / 規範依據'],
      [
        [
          `設計地震 K（H=${bf.depthM.toFixed(1)}m，採計 ${bf.effectiveDepthM.toFixed(1)}m）`,
          bf.kDesign.toFixed(4),
          `${bf.forceDesign.toFixed(3)} tf`,
          '0.1 × (1 - H/40) × SDS × I（公式 2-16）',
        ],
        [
          `中小度地震 K*（不含近斷層放大）`,
          bf.kModerate.toFixed(4),
          `${bf.forceModerate.toFixed(3)} tf`,
          `[0.1 × (1 - H/40) × SDS_base × I] / ${bf.moderateDivisor}（2.10.1 節）`,
        ],
        [
          `最大考量地震 KM`,
          bf.kMce.toFixed(4),
          `${bf.forceMce.toFixed(3)} tf`,
          '0.1 × (1 - H/40) × SMS × I（2.10.2 節）',
        ],
      ]
    ),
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
    )
  );

  // 九、容許層間相對側向位移角之地震力（規範 2.16 節）
  const df = res.driftForce;
  children.push(
    makeHeading('九、容許層間相對側向位移角之地震力（規範 2.16 節）'),
    makeBody(`依${df.formulaRef}，檢核各樓層相對側向位移角不得超過 0.005，採不計 αy 折減之中小度地震力進行彈性變位分析：`),
    makeTable(
      ['檢核項目', '計算值', '公式與說明'],
      [
        ['位移角檢核用地震力 V_drift', `${df.vDrift.toFixed(3)} tf`, `[(I × Fu) / ${df.divisor}] × (SaD/Fu)m_base × W = αy × V*`],
        ['位移檢核地震力係數 C_drift', df.cDrift.toFixed(4), `V_drift / W = ${(df.cDrift * 100).toFixed(2)}% W`],
        ['與最小設計地震力之縮放比 V_drift / Vd', `${df.scaleRatioToVd.toFixed(4)}（${(df.scaleRatioToVd * 100).toFixed(1)}%）`, '可供結構分析軟體縮放檢核位移角'],
        ['容許層間相對側向位移角上限', '≤ 0.005（0.5%）', '須計及平移與扭轉位移（規範 2.16.1 節）'],
        ['設計地震位移放大倍數（2.16.2 節解說）', `${df.inelasticAmplification.toFixed(3)}`, '1.4 × αy × Ra（依公式 2-3 設計地震力所產生之彈性位移放大）'],
        ['建築物之間隔檢核係數（2.16.2 節）', `${df.separationMultiplier.toFixed(3)}`, '0.6 × 1.4 × αy × Ra（必要時應包括 P-Δ 效應）'],
      ]
    )
  );

  // 十、柱垂直地震力（規範 2.18 節）
  const vf = res.verticalForce;
  children.push(
    makeHeading('十、柱垂直地震力（規範 2.18 節）'),
    makeBody(`依規範 2.18 節解說，柱因與地表一起上下運動，其垂直地震力為柱單位長度重量乘以單位長度係數。${vf.regionNote}`),
    makeTable(
      ['柱垂直地震力項目', '計算值', '公式與規範依據'],
      [
        ['工址區位與垂直／水平比值', `${vf.ratioLabel}（${vf.ratio.toFixed(4)}）`, '一般區域與臺北盆地採 0.40 SDS I / 2αy；近斷層工址採 0.80 SDS I / 3αy'],
        ['計算公式與代入', vf.substitutionText, vf.formulaText],
        ['柱垂直地震力單位長度係數', vf.columnUnitLengthCoeff.toFixed(4), '柱垂直地震力 = 柱單位長度重量 × 此係數（規範 2.18 節解說）'],
      ]
    )
  );

  // 十一、設計反應譜圖
  if (chartPngBytes && chartPngBytes.length > 0) {
    children.push(
      makeHeading('十一、設計反應譜圖（設計 DBE、最大考量 MCE 與中小度地震 SaD*）'),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            type: 'png',
            data: chartPngBytes,
            transformation: {
              width: 580,
              height: 310,
            },
          }),
        ],
        spacing: { before: 100, after: 120 },
      })
    );
  }

  // 十二、地震力豎向分配、層剪力與傾倒力矩（規範 2.11 節 & 2.15 節）
  const vd = res.verticalDistribution;
  children.push(
    makeHeading('十二、地震力豎向分配、層剪力與傾倒力矩（規範 2.11 節 & 2.15 節）'),
    makeBody(
      `依規範公式 (2-17) 與 (2-18) 進行地上 ${vd.storyCount} 層豎向地震力分配：${vd.ftFormulaNote}，頂層外加集中橫力 Ft = ${vd.ft.toFixed(3)} tf。基底剪力 V_base = ${vd.baseShear.toFixed(3)} tf（${(vd.baseShearCoeff * 100).toFixed(2)}% W），基底傾倒力矩 M0 = ${vd.baseOverturningMoment.toFixed(2)} tf·m（表 2-8 折減因子 τ = ${vd.baseTau.toFixed(2)}，未折減 ${vd.baseOverturningMomentUnreduced.toFixed(2)} tf·m）。`
    )
  );

  if (storyChartPngBytes && storyChartPngBytes.length > 0) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            type: 'png',
            data: storyChartPngBytes,
            transformation: {
              width: 580,
              height: 285,
            },
          }),
        ],
        spacing: { before: 80, after: 120 },
      })
    );
  }

  children.push(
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
    )
  );

  const doc = new Document({
    creator: '台灣耐震反應譜計算系統',
    title: titleName,
    description: '建築物耐震設計反應譜及設計地震力計算報告書',
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(doc);
  const safeFile = titleName.replace(/[\\/:*?"<>|]/g, '_');
  downloadBlob(blob, `${safeFile}_計算書.docx`);
}
