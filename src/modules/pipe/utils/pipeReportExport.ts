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
import type { BuriedPipeInput, BuriedPipeResult } from '../types/pipe';
import { PIPE_LINING_OPTIONS } from '../data/pipeCatalog';
import { buildPipeReportCharts } from './pipeChartSvg';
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

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(name: string): string {
  return (name || 'buried_steel_pipe')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .slice(0, 60);
}

export function exportPipeCsv(input: BuriedPipeInput, result: BuriedPipeResult): void {
  const { shared, case1, case2, minCover } = result;
  const rows: string[][] = [
    ['明挖埋地鋼管雙工況變形與結構檢核報表 (AWWA M11 / AASHTO LRFD)'],
    ['專案名稱', input.projectName],
    ['鋼管規格', `D=${input.diameterMm} mm, t=${input.thicknessMm} mm, D/t=${shared.dOverT.toFixed(1)}`],
    ['鋼材參數', `E=${input.elasticModulusMpa} MPa, σy=${input.yieldStrengthMpa} MPa, FSy=${input.fsYield}, FSb=${input.fsBuckling}`],
    ['回填土參數', `γ=${input.soilUnitWeightKNm3} kN/m³, E'=${input.soilReactionModulusMpa} MPa, K=${input.beddingConstantK}, hw=${input.groundwaterHeightM} m`],
    ['管土剛度', `S_pipe=${shared.pipeStiffnessKpa.toFixed(2)} kPa, S_soil=${shared.soilStiffnessKpa.toFixed(2)} kPa, S_total=${shared.totalStiffnessKpa.toFixed(2)} kPa`],
    ['最小安全覆土 Hmin', minCover.minSafeCoverStep01M !== null ? `${minCover.minSafeCoverStep01M.toFixed(1)} m` : '未找到'],
    [],
    ['檢核項目', `工況一：回填夯實 (H1=${case1.coverDepthM.toFixed(2)}m)`, `工況二：完工通車 (H2=${case2.coverDepthM.toFixed(2)}m)`, '允許限值', '工況一判定', '工況二判定'],
    ['覆土靜載重 Pd (kPa)', case1.deadLoadKpa.toFixed(2), case2.deadLoadKpa.toFixed(2), '-', '-', '-'],
    ['活載重壓力 PL (kPa)', case1.liveLoadKpa.toFixed(2), case2.liveLoadKpa.toFixed(2), '-', '-', '-'],
    ['總垂直壓力 P_total (kPa)', case1.totalPressureKpa.toFixed(2), case2.totalPressureKpa.toFixed(2), '-', '-', '-'],
    ['徑向變形率 Δx/D (%)', `${case1.deflectionPct.toFixed(3)}% (${case1.deflectionMm.toFixed(2)} mm)`, `${case2.deflectionPct.toFixed(3)}% (${case2.deflectionMm.toFixed(2)} mm)`, `<= ${shared.allowableDeflectionPct.toFixed(2)}%`, case1.deflectionPass ? 'OK' : 'NG', case2.deflectionPass ? 'OK' : 'NG'],
    ['管壁環向壓應力 σ (MPa)', case1.hoopStressMpa.toFixed(2), case2.hoopStressMpa.toFixed(2), `<= ${shared.allowableStressMpa.toFixed(2)} MPa`, case1.hoopStressPass ? 'OK' : 'NG', case2.hoopStressPass ? 'OK' : 'NG'],
    ['允許挫屈壓力 qa (kPa)', case1.allowableBucklingKpa.toFixed(2), case2.allowableBucklingKpa.toFixed(2), 'qa >= P_total', case1.bucklingPass ? 'OK' : 'NG', case2.bucklingPass ? 'OK' : 'NG'],
    [],
    ['覆土深度敏感度曲線表'],
    ['覆土 H (m)', '工況一 Δx/D (%)', '工況二 Δx/D (%)', '工況一 Ptot (kPa)', '工況二 Ptot (kPa)', '允許挫屈 qa (kPa)'],
    ...result.curvePoints.map((pt) => [
      pt.coverDepthM.toFixed(1),
      pt.case1DeflectionPct.toFixed(3),
      pt.case2DeflectionPct.toFixed(3),
      pt.case1TotalPressureKpa.toFixed(2),
      pt.case2TotalPressureKpa.toFixed(2),
      pt.case1AllowableBucklingKpa.toFixed(2),
    ]),
  ];

  const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${sanitizeFilename(input.projectName)}_埋地鋼管檢核.csv`);
}

function makeCell(
  text: string,
  options?: {
    bold?: boolean;
    header?: boolean;
    fill?: string;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  },
) {
  return new TableCell({
    shading: options?.header
      ? { type: ShadingType.CLEAR, fill: ENG_COLOR.navyMid }
      : options?.fill
        ? { type: ShadingType.CLEAR, fill: options.fill }
        : undefined,
    margins: { top: 75, bottom: 75, left: 100, right: 100 },
    children: [
      new Paragraph({
        alignment: options?.align ?? AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: options?.bold || options?.header,
            color: options?.color ?? (options?.header ? ENG_COLOR.white : ENG_COLOR.navy),
            size: 18,
            font: ENG_FONT_CJK,
          }),
        ],
      }),
    ],
  });
}

function buildTable(headers: string[], rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.navyMid },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: ENG_COLOR.navyMid },
      left: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
      right: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate300 },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: ENG_COLOR.slate200 },
    },
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: headers.map((h) => makeCell(h, { header: true, align: AlignmentType.CENTER })),
      }),
      ...rows.map(
        (r, rIdx) =>
          new TableRow({
            cantSplit: true,
            children: r.map((val, idx) => {
              const isOk = val === 'OK';
              const isNg = val === 'NG';
              return makeCell(val, {
                bold: idx === 0 || isOk || isNg,
                fill: isOk
                  ? ENG_COLOR.passBg
                  : isNg
                    ? ENG_COLOR.failBg
                    : rIdx % 2 === 1
                      ? ENG_COLOR.slate50
                      : undefined,
                color: isOk ? ENG_COLOR.pass : isNg ? ENG_COLOR.fail : undefined,
                align: idx === 0 ? AlignmentType.LEFT : isOk || isNg ? AlignmentType.CENTER : AlignmentType.RIGHT,
              });
            }),
          }),
      ),
    ],
  });
}

export async function exportPipeWordReport(
  input: BuriedPipeInput,
  result: BuriedPipeResult,
): Promise<void> {
  const { shared, case1, case2, minCover } = result;
  const liningLabel =
    PIPE_LINING_OPTIONS.find((o) => o.id === input.liningType)?.label ?? '自訂限值';
  const today = new Date().toISOString().slice(0, 10);

  // Render 300-DPI engineering diagrams in parallel
  const charts = await buildPipeReportCharts(input, result);

  const body = (text: string, boldPrefix?: string) =>
    new Paragraph({
      spacing: { after: 80, line: 300 },
      children: [
        ...(boldPrefix
          ? [
              new TextRun({
                text: boldPrefix,
                bold: true,
                size: 19,
                color: ENG_COLOR.navy,
                font: ENG_FONT_CJK,
              }),
            ]
          : []),
        new TextRun({
          text,
          size: 19,
          color: ENG_COLOR.slate700,
          font: ENG_FONT_CJK,
        }),
      ],
    });

  const coverElements = buildEngineeringCoverPage({
    classificationBadge: 'BURIED STEEL PIPE CALCULATION BOOK · 埋地鋼管結構計算書',
    documentCode: `PIPE-${input.diameterMm}x${input.thicknessMm}`,
    projectName: input.projectName || '明挖埋地鋼管工程',
    title: '明挖埋地鋼管雙工況變形與結構檢核計算書',
    subtitle: 'Buried Steel Pipe Dual-Case Deflection, Hoop Stress & Buckling Verification (AWWA M11 / AASHTO LRFD)',
    designCode: 'AWWA M11 (Steel Pipe Design) · Spangler Modified Iowa Equation · AASHTO LRFD Live Load Distribution',
    overallStatus: result.overallPass ? 'PASS' : 'NG',
    dateStr: today,
    kpis: [
      {
        label: '綜合檢核狀態',
        value: result.overallPass ? 'ALL PASS' : 'NG 需修正',
        subtext: result.governingCase === 'case1' ? '控制工況：工況一回填夯實' : '控制工況：工況二完工通車',
        tone: result.overallPass ? 'pass' : 'fail',
      },
      {
        label: '最大徑向變形率 Δx/D',
        value: `${result.maxDeflectionPct.toFixed(3)} %`,
        subtext: `允許限值 ≤ ${shared.allowableDeflectionPct.toFixed(2)} %`,
        tone: case1.deflectionPass && case2.deflectionPass ? 'pass' : 'fail',
      },
      {
        label: '最大應力/穩定檢核比',
        value: `${(result.maxUtilization * 100).toFixed(1)} %`,
        subtext: `D/t = ${shared.dOverT.toFixed(1)} (${shared.peakingRisk ? '需設米字撐' : '剛度良好'})`,
        tone: result.maxUtilization <= 1.0 ? 'sky' : 'fail',
      },
      {
        label: '最小安全覆土 Hmin',
        value: minCover.minSafeCoverStep01M !== null ? `${minCover.minSafeCoverStep01M.toFixed(1)} m` : '未收斂',
        subtext: `設計覆土 H1=${case1.coverDepthM.toFixed(2)}m / H2=${case2.coverDepthM.toFixed(2)}m`,
        tone: minCover.currentCoverSufficient ? 'navy' : 'warn',
      },
    ],
    metadata: [
      { label: '專案名稱', value: input.projectName || '明挖埋地鋼管專案' },
      { label: '鋼管尺寸', value: `Ø${input.diameterMm} mm × t = ${input.thicknessMm} mm (D/t = ${shared.dOverT.toFixed(1)})` },
      { label: '鋼材等級與降伏', value: `E = ${input.elasticModulusMpa.toLocaleString()} MPa, σy = ${input.yieldStrengthMpa} MPa` },
      { label: '內外襯保護類型', value: `${liningLabel} ([Δx/D] ≤ ${shared.allowableDeflectionPct.toFixed(2)}%)` },
      { label: '土壤與回填參數', value: `γ = ${input.soilUnitWeightKNm3} kN/m³, E' = ${input.soilReactionModulusMpa} MPa, K = ${input.beddingConstantK}` },
      { label: '地下水與安全係數', value: `hw = ${input.groundwaterHeightM} m, FSy = ${input.fsYield}, FSb = ${input.fsBuckling}` },
    ],
    chapters: [
      { no: 'CH 01', title: '基本設計條件與管土共用剛度推導', detail: '鋼管截面慣性矩、管環剛度與土壤被動反力剛度' },
      { no: 'CH 02', title: '雙工況檢核結果彙整與剖面圖說', detail: '工況一回填夯實與工況二通車載重比較表與剖面擴散圖' },
      { no: 'CH 03', title: '工況一（回填夯實階段）詳細公式推導', detail: '覆土靜載、機具活載擴散、Iowa 變形、環向應力與挫屈檢核' },
      { no: 'CH 04', title: '工況二（完工通車階段）詳細公式推導', detail: 'AASHTO 衝擊係數、雙輪重疊擴散、長期滯後變形與穩定檢核' },
      { no: 'CH 05', title: '覆土深度敏感度分析與施工建議', detail: '覆土敏感度雙圖、最小覆土 Hmin 反算與米字撐建議' },
    ],
    figures: ['圖 1：雙工況埋地鋼管覆土與活載重擴散剖面比較圖', '圖 2：覆土深度敏感度分析圖（徑向變形率與挫屈壓力）'],
  });

  const children: Array<Paragraph | Table> = [
    ...coverElements,

    // Chapter 1
    buildChapterHeading('一、基本輸入條件與管土共用剛度推導'),
    buildTable(
      ['參數類別', '參數說明', '設計數值'],
      [
        ['鋼管幾何', '管徑 D × 壁厚 t（徑厚比 D/t）', `${input.diameterMm} mm × ${input.thicknessMm} mm (D/t = ${shared.dOverT.toFixed(1)})`],
        ['鋼材材料', '彈性模數 E / 降伏強度 σy', `${input.elasticModulusMpa.toLocaleString()} MPa / ${input.yieldStrengthMpa} MPa`],
        ['襯裡保護', '內外襯類型與允許變形率 [Δx/D]', `${liningLabel}（≤ ${shared.allowableDeflectionPct.toFixed(2)}%）`],
        ['回填土壤', '單位重 γ / 反力模數 E\' / 墊層係數 K', `${input.soilUnitWeightKNm3} kN/m³ / ${input.soilReactionModulusMpa} MPa / K = ${input.beddingConstantK}`],
        ['地下水與安全係數', '水位高度 hw / FSy / FSb', `hw = ${input.groundwaterHeightM} m / FSy = ${input.fsYield} / FSb = ${input.fsBuckling}`],
        ['管土剛度分母', 'S_pipe + S_soil = S_total', `${shared.pipeStiffnessKpa.toFixed(2)} + ${shared.soilStiffnessKpa.toFixed(2)} = ${shared.totalStiffnessKpa.toFixed(2)} kPa`],
      ],
    ),
    buildSpacerParagraph(120),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 1.1',
      title: '單位管長慣性矩與管環抗彎剛度',
      codeRef: 'AWWA M11 Ch. 6',
      eqNo: '(1-1)',
      formula: 'I = \\frac{t^{3}}{12}, \\quad S_{pipe} = \\frac{8 E I}{D^{3}}',
      substitution: `I = \\frac{${shared.thicknessM.toFixed(4)}^{3}}{12} = ${shared.momentOfInertiaM4PerM.toExponential(3)}\\text{ m}^{4}/\\text{m}, \\quad S_{pipe} = \\frac{8 \\times ${shared.elasticModulusKpa.toLocaleString()} \\times ${shared.momentOfInertiaM4PerM.toExponential(3)}}{${shared.diameterM.toFixed(3)}^{3}} = ${shared.pipeStiffnessKpa.toFixed(2)}\\text{ kPa}`,
      result: `S_pipe = ${shared.pipeStiffnessKpa.toFixed(2)} kPa；管壁徑厚比 D/t = ${shared.dOverT.toFixed(1)}`,
      note: shared.peakingRisk ? 'D/t > 120 屬柔性薄壁管，回填夯實期間建議增設管內米字撐 (Stulling)。' : 'D/t ≤ 120，管環局部隆起 (Peaking) 風險可控。',
    }),
    buildSpacerParagraph(100),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 1.2',
      title: '土壤被動反力剛度與管土合成剛度',
      codeRef: 'Spangler Modified Iowa',
      eqNo: '(1-2)',
      formula: 'S_{soil} = 0.061 E^{\\prime}, \\quad S_{total} = S_{pipe} + S_{soil}',
      substitution: `S_{soil} = 0.061 \\times ${shared.soilModulusKpa.toLocaleString()} = ${shared.soilStiffnessKpa.toFixed(2)}\\text{ kPa}, \\quad S_{total} = ${shared.pipeStiffnessKpa.toFixed(2)} + ${shared.soilStiffnessKpa.toFixed(2)} = ${shared.totalStiffnessKpa.toFixed(2)}\\text{ kPa}`,
      result: `管土合成剛度分母 S_total = ${shared.totalStiffnessKpa.toFixed(2)} kPa；允許環向壓應力 [σ] = σy / FSy = ${shared.allowableStressMpa.toFixed(2)} MPa`,
    }),

    // Chapter 2
    buildChapterHeading('二、雙工況檢核結果彙整與剖面圖說', true),
    buildTable(
      [
        '檢核項目',
        `工況一：回填夯實 (H1=${case1.coverDepthM.toFixed(2)} m)`,
        `工況二：完工通車 (H2=${case2.coverDepthM.toFixed(2)} m)`,
        '允許限值',
        '綜合判定',
      ],
      [
        ['覆土靜載重 Pd', `${case1.deadLoadKpa.toFixed(2)} kPa`, `${case2.deadLoadKpa.toFixed(2)} kPa`, '—', '—'],
        ['活載重壓力 PL', `${case1.liveLoadKpa.toFixed(2)} kPa`, `${case2.liveLoadKpa.toFixed(2)} kPa`, '—', '—'],
        ['總垂直壓力 P_total', `${case1.totalPressureKpa.toFixed(2)} kPa`, `${case2.totalPressureKpa.toFixed(2)} kPa`, '—', '—'],
        [
          '徑向變形率 Δx/D',
          `${case1.deflectionPct.toFixed(3)}% (${case1.deflectionMm.toFixed(2)} mm)`,
          `${case2.deflectionPct.toFixed(3)}% (${case2.deflectionMm.toFixed(2)} mm)`,
          `≤ ${shared.allowableDeflectionPct.toFixed(2)}%`,
          case1.deflectionPass && case2.deflectionPass ? 'OK' : 'NG',
        ],
        [
          '管壁環向壓應力 σ',
          `${case1.hoopStressMpa.toFixed(2)} MPa`,
          `${case2.hoopStressMpa.toFixed(2)} MPa`,
          `≤ ${shared.allowableStressMpa.toFixed(2)} MPa`,
          case1.hoopStressPass && case2.hoopStressPass ? 'OK' : 'NG',
        ],
        [
          '允許挫屈壓力 qa',
          `${case1.allowableBucklingKpa.toFixed(2)} kPa`,
          `${case2.allowableBucklingKpa.toFixed(2)} kPa`,
          'qa ≥ P_total',
          case1.bucklingPass && case2.bucklingPass ? 'OK' : 'NG',
        ],
      ],
    ),
    buildSpacerParagraph(120),
    ...buildEngineeringFigureFrame(
      charts.crossSectionChart,
      '圖 1：雙工況埋地鋼管覆土深度、活載重應力擴散與管體變形剖面比較圖',
      `鋼管 Ø${input.diameterMm}×t${input.thicknessMm} mm ｜ 工況一 H1=${case1.coverDepthM.toFixed(2)} m ｜ 工況二 H2=${case2.coverDepthM.toFixed(2)} m`,
    ),

    // Chapter 3
    buildChapterHeading('三、工況一（施工回填夯實階段）詳細公式推導', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 3.1',
      title: '工況一：臨時覆土靜載重與夯實機具活載重擴散',
      codeRef: 'AASHTO / Boussinesq 擴散法',
      eqNo: '(3-1)',
      formula: 'P_{d1} = \\gamma H_{1}, \\quad P_{L1} = \\frac{F_{1}}{(B_{1} + \\alpha_{1} H_{1})(L_{1} + \\alpha_{1} H_{1})}, \\quad P_{total,1} = P_{d1} + P_{L1}',
      substitution: `P_{d1} = ${input.soilUnitWeightKNm3} \\times ${case1.coverDepthM.toFixed(2)} = ${case1.deadLoadKpa.toFixed(2)}\\text{ kPa}, \\quad P_{L1} = \\frac{${case1.effectiveForceKN.toFixed(2)}}{${case1.spreadWidthM.toFixed(3)} \\times ${case1.spreadLengthM.toFixed(3)}} = ${case1.liveLoadKpa.toFixed(2)}\\text{ kPa}`,
      result: `總垂直壓力 P_total,1 = ${case1.deadLoadKpa.toFixed(2)} + ${case1.liveLoadKpa.toFixed(2)} = ${case1.totalPressureKpa.toFixed(2)} kPa（管頂擴散面積 ${case1.spreadAreaM2.toFixed(3)} m²）`,
    }),
    buildSpacerParagraph(90),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 3.2',
      title: '工況一：Modified Iowa 徑向變形率檢核',
      codeRef: 'AWWA M11 Eq. (6-3)',
      eqNo: '(3-2)',
      formula: '\\frac{\\Delta x_{1}}{D} = \\frac{K (D_{L1} P_{d1} + P_{L1})}{S_{pipe} + S_{soil}} \\times 100\\%',
      substitution: `\\frac{\\Delta x_{1}}{D} = \\frac{${input.beddingConstantK} \\times (${input.deflectionLag1} \\times ${case1.deadLoadKpa.toFixed(2)} + ${case1.liveLoadKpa.toFixed(2)})}{${shared.totalStiffnessKpa.toFixed(2)}} \\times 100\\% = ${case1.deflectionPct.toFixed(3)}\\%`,
      result: `Δx1 / D = ${case1.deflectionPct.toFixed(3)}% (Δx1 = ${case1.deflectionMm.toFixed(2)} mm) ${case1.deflectionPass ? '≤' : '>'} [${shared.allowableDeflectionPct.toFixed(2)}%] (D/C = ${case1.deflectionUtilization.toFixed(3)})`,
      pass: case1.deflectionPass,
    }),
    buildSpacerParagraph(90),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 3.3',
      title: '工況一：管壁環向壓應力檢核',
      codeRef: 'AWWA M11 Ring Compression',
      eqNo: '(3-3)',
      formula: '\\sigma_{1} = \\frac{P_{total,1} \\cdot D}{2 t} \\le \\frac{\\sigma_{y}}{FS_{y}}',
      substitution: `\\sigma_{1} = \\frac{${case1.totalPressureKpa.toFixed(2)} \\times ${shared.diameterM.toFixed(3)}}{2 \\times ${shared.thicknessM.toFixed(4)}} = ${case1.hoopStressKpa.toFixed(1)}\\text{ kPa} = ${case1.hoopStressMpa.toFixed(2)}\\text{ MPa}`,
      result: `σ1 = ${case1.hoopStressMpa.toFixed(2)} MPa ${case1.hoopStressPass ? '≤' : '>'} [σ] = ${shared.allowableStressMpa.toFixed(2)} MPa (D/C = ${case1.hoopStressUtilization.toFixed(3)})`,
      pass: case1.hoopStressPass,
    }),
    buildSpacerParagraph(90),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 3.4',
      title: '工況一：環向土壤支撐挫屈穩定檢核',
      codeRef: 'AWWA M11 Eq. (6-8)',
      eqNo: '(3-4)',
      formula: 'q_{a1} = \\frac{1}{FS_{b}} \\sqrt{32 R_{w1} B^{\\prime}_{1} E^{\\prime} \\frac{E I}{D^{3}}}, \\quad R_{w1} = 1 - 0.33 \\frac{h_{w,eff}}{H_{1}}',
      substitution: `R_{w1} = ${case1.buoyancyFactorRw.toFixed(4)}, \\quad B^{\\prime}_{1} = ${case1.empiricalSupportBPrime.toFixed(4)}, \\quad q_{a1} = \\frac{1}{${input.fsBuckling}} \\sqrt{32 \\times ${case1.buoyancyFactorRw.toFixed(4)} \\times ${case1.empiricalSupportBPrime.toFixed(4)} \\times ${shared.soilModulusKpa.toLocaleString()} \\times ${shared.eiOverD3Kpa.toFixed(2)}} = ${case1.allowableBucklingKpa.toFixed(2)}\\text{ kPa}`,
      result: `P_total,1 = ${case1.totalPressureKpa.toFixed(2)} kPa ${case1.bucklingPass ? '≤' : '>'} qa1 = ${case1.allowableBucklingKpa.toFixed(2)} kPa (D/C = ${case1.bucklingUtilization.toFixed(3)})`,
      pass: case1.bucklingPass,
    }),

    // Chapter 4
    buildChapterHeading('四、工況二（完工通車車輛經過階段）詳細公式推導', true),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 4.1',
      title: '工況二：最終覆土靜載重與 AASHTO LRFD 動態衝擊係數',
      codeRef: 'AASHTO LRFD §3.6.2.2',
      eqNo: '(4-1)',
      formula: 'P_{d2} = \\gamma H_{2}, \\quad IM = 0.33 (1 - 0.41 H_{2}) \\ge 0',
      substitution: `P_{d2} = ${input.soilUnitWeightKNm3} \\times ${case2.coverDepthM.toFixed(2)} = ${case2.deadLoadKpa.toFixed(2)}\\text{ kPa}, \\quad IM = ${case2.impactFactorIM.toFixed(4)}\\; (${case2.impactFactorPct.toFixed(2)}\\%)`,
      result: `最終覆土靜載重 Pd2 = ${case2.deadLoadKpa.toFixed(2)} kPa；衝擊放大係數 (1 + IM) = ${(1 + case2.impactFactorIM).toFixed(4)}`,
    }),
    buildSpacerParagraph(90),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 4.2',
      title: '工況二：車輪活載重擴散與同軸雙輪重疊檢核',
      codeRef: 'AASHTO LRFD §3.6.1.2.6',
      eqNo: '(4-2)',
      formula: 'b_{spread} = b_{0} + LLDF \\cdot H_{2}, \\quad l_{spread} = l_{0} + LLDF \\cdot H_{2}, \\quad P_{L2} = \\frac{n_{axle} P_{w} (1 + IM)}{b_{eff} \\cdot l_{spread}}',
      substitution: `b_{spread} = ${case2.spreadWidthM.toFixed(3)}\\text{ m}, \\quad l_{spread} = ${case2.spreadLengthM.toFixed(3)}\\text{ m}, \\quad P_{L2} = \\frac{${case2.effectiveAxleFactor} \\times ${input.wheelLoadKN.toFixed(2)} \\times ${(1 + case2.impactFactorIM).toFixed(4)}}{${case2.effectiveTotalWidthM.toFixed(3)} \\times ${case2.spreadLengthM.toFixed(3)}} = ${case2.liveLoadKpa.toFixed(2)}\\text{ kPa}`,
      result: `總垂直壓力 P_total,2 = ${case2.deadLoadKpa.toFixed(2)} + ${case2.liveLoadKpa.toFixed(2)} = ${case2.totalPressureKpa.toFixed(2)} kPa`,
      note: case2.isOverlapping
        ? `b_spread (${case2.spreadWidthM.toFixed(3)} m) > 同軸輪距 Sw (${input.wheelSpacingM.toFixed(2)} m)，採左右雙輪重疊總寬 b_eff = ${case2.effectiveTotalWidthM.toFixed(3)} m（雙側載重 2Pw）。`
        : `b_spread (${case2.spreadWidthM.toFixed(3)} m) ≤ 同軸輪距 Sw (${input.wheelSpacingM.toFixed(2)} m)，左右輪未重疊，採單側輪組 Pw。`,
    }),
    buildSpacerParagraph(90),
    buildFormulaDerivationCard({
      stepBadge: 'STEP 4.3',
      title: '工況二：長期滯後徑向變形率、環向壓應力與挫屈檢核',
      codeRef: 'AWWA M11 Eq. (6-3) & (6-8)',
      eqNo: '(4-3)',
      formula: '\\frac{\\Delta x_{2}}{D} = \\frac{K (D_{L2} P_{d2} + P_{L2})}{S_{total}}, \\quad \\sigma_{2} = \\frac{P_{total,2} D}{2 t}, \\quad q_{a2} = \\frac{1}{FS_{b}} \\sqrt{32 R_{w2} B^{\\prime}_{2} E^{\\prime} \\frac{E I}{D^{3}}}',
      substitution: `\\frac{\\Delta x_{2}}{D} = ${case2.deflectionPct.toFixed(3)}\\%\\;(${case2.deflectionMm.toFixed(2)}\\text{ mm}), \\quad \\sigma_{2} = ${case2.hoopStressMpa.toFixed(2)}\\text{ MPa}, \\quad q_{a2} = ${case2.allowableBucklingKpa.toFixed(2)}\\text{ kPa}`,
      result: `變形 ${case2.deflectionPass ? 'OK' : 'NG'} (D/C=${case2.deflectionUtilization.toFixed(3)}) ｜ 環向應力 ${case2.hoopStressPass ? 'OK' : 'NG'} (D/C=${case2.hoopStressUtilization.toFixed(3)}) ｜ 挫屈 ${case2.bucklingPass ? 'OK' : 'NG'} (D/C=${case2.bucklingUtilization.toFixed(3)})`,
      pass: case2.overallPass,
    }),

    // Chapter 5
    buildChapterHeading('五、覆土深度敏感度分析與施工建議', true),
    ...buildEngineeringFigureFrame(
      charts.sensitivityChart,
      '圖 2：埋地鋼管覆土深度敏感度曲線（徑向變形率 Δx/D 與挫屈安全餘裕）',
      `最小安全覆土反算 Hmin = ${minCover.minSafeCoverStep01M !== null ? `${minCover.minSafeCoverStep01M.toFixed(1)} m` : '未收斂'} ｜ 允許變形限值 [${shared.allowableDeflectionPct.toFixed(2)}%]`,
    ),
    buildSubHeading('5.1 最小安全覆土反算與綜合結論'),
    body(
      minCover.minSafeCoverStep01M !== null
        ? `依規範由 0.3 m 起以 0.1 m 遞增反算，最小安全覆土厚度 Hmin = ${minCover.minSafeCoverStep01M.toFixed(1)} m（0.05 m 細化反算為 ${minCover.minSafeCoverPreciseM?.toFixed(2)} m）。${shared.peakingRisk ? '【注意】D/t > 120 建議設置管內米字撐（Stulling）。' : 'D/t ≤ 120，管側夯實隆起風險可控。'}`
        : '於搜尋範圍內無滿足檢核之最小覆土厚度，建議強化回填壓實（提高 E\'）或加厚管壁。',
      '最小安全覆土：',
    ),
    body(
      result.overallPass
        ? '雙工況所有檢核項目（徑向變形率、管壁環向壓應力、環向挫屈穩定）均符合 AWWA M11 與 AASHTO LRFD 規範要求，結構安全無虞。'
        : '檢核結果存在未通過項目（NG），請依下方工程建議調整覆土厚度、管側壓實度（E\'）、鋼管壁厚或施工夯實機具。',
      '總體檢核判定：',
    ),
    ...result.warnings.map((w) => body(w, '• ')),
  ];

  const doc = new Document({
    sections: [
      {
        properties: buildEngineeringSectionProps({ titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `埋地鋼管結構計算書 — ${input.projectName || 'Buried Pipe'}`,
            `AWWA M11 & AASHTO LRFD ｜ Ø${input.diameterMm}×t${input.thicknessMm}`,
          ),
        },
        footers: {
          default: buildEngineeringFooter(`明挖埋地鋼管雙工況變形與結構檢核計算書 ｜ ${today}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFilename(input.projectName)}_埋地鋼管計算書.docx`);
}
