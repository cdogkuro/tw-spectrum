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
import type { BuriedPipeInput, BuriedPipeResult } from '../types/pipe';
import { PIPE_LINING_OPTIONS } from '../data/pipeCatalog';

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

function makeCell(text: string, options?: { bold?: boolean; header?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType] }) {
  return new TableCell({
    shading: options?.header
      ? { type: ShadingType.CLEAR, fill: '1E3A5F' }
      : undefined,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    children: [
      new Paragraph({
        alignment: options?.align ?? AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: options?.bold || options?.header,
            color: options?.header ? 'FFFFFF' : '1E293B',
            size: 19,
            font: 'Microsoft JhengHei',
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
      top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h) => makeCell(h, { header: true, align: AlignmentType.CENTER })),
      }),
      ...rows.map(
        (r) =>
          new TableRow({
            children: r.map((val, idx) =>
              makeCell(val, {
                bold: idx === 0,
                align: idx === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT,
              })
            ),
          })
      ),
    ],
  });
}

export async function exportPipeWordReport(
  input: BuriedPipeInput,
  result: BuriedPipeResult
): Promise<void> {
  const { shared, case1, case2, minCover } = result;
  const liningLabel =
    PIPE_LINING_OPTIONS.find((o) => o.id === input.liningType)?.label ?? '自訂限值';

  const heading = (text: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240, after: 120 },
      children: [
        new TextRun({
          text,
          bold: true,
          color: '0F172A',
          size: 24,
          font: 'Microsoft JhengHei',
        }),
      ],
    });

  const body = (text: string, boldPrefix?: string) =>
    new Paragraph({
      spacing: { after: 80 },
      children: [
        ...(boldPrefix
          ? [
              new TextRun({
                text: boldPrefix,
                bold: true,
                size: 20,
                font: 'Microsoft JhengHei',
              }),
            ]
          : []),
        new TextRun({
          text,
          size: 20,
          font: 'Microsoft JhengHei',
        }),
      ],
    });

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: '明挖埋地鋼管雙工況變形與結構檢核計算書',
                bold: true,
                size: 30,
                color: '0F172A',
                font: 'Microsoft JhengHei',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: `專案名稱：${input.projectName} ｜ 依據規範：AWWA M11 & AASHTO LRFD`,
                size: 20,
                color: '475569',
                font: 'Microsoft JhengHei',
              }),
            ],
          }),

          heading('一、基本輸入條件與共用剛度'),
          buildTable(
            ['參數類別', '參數說明', '設計數值'],
            [
              ['鋼管幾何', '管徑 D × 壁厚 t（徑厚比 D/t）', `${input.diameterMm} mm × ${input.thicknessMm} mm (D/t = ${shared.dOverT.toFixed(1)})`],
              ['鋼材材料', '彈性模數 E / 降伏強度 σy', `${input.elasticModulusMpa.toLocaleString()} MPa / ${input.yieldStrengthMpa} MPa`],
              ['襯裡保護', '內外襯類型與允許變形率 [Δx/D]', `${liningLabel}（≤ ${shared.allowableDeflectionPct.toFixed(2)}%）`],
              ['回填土壤', '單位重 γ / 反力模數 E\' / 墊層係數 K', `${input.soilUnitWeightKNm3} kN/m³ / ${input.soilReactionModulusMpa} MPa / K = ${input.beddingConstantK}`],
              ['地下水與安全係數', '水位高度 hw / FSy / FSb', `hw = ${input.groundwaterHeightM} m / FSy = ${input.fsYield} / FSb = ${input.fsBuckling}`],
              ['管土剛度分母', 'S_pipe + S_soil = S_total', `${shared.pipeStiffnessKpa.toFixed(2)} + ${shared.soilStiffnessKpa.toFixed(2)} = ${shared.totalStiffnessKpa.toFixed(2)} kPa`],
            ]
          ),

          heading('二、雙工況檢核結果彙整表'),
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
            ]
          ),

          heading('三、工況一（施工回填夯實階段）計算明細'),
          body(`Pd1 = γ·H1 = ${input.soilUnitWeightKNm3} × ${case1.coverDepthM.toFixed(2)} = ${case1.deadLoadKpa.toFixed(2)} kPa`, '1. 臨時覆土靜載重：'),
          body(`等效載重 F1 = ${case1.effectiveForceKN.toFixed(2)} kN，管頂擴散面積 = ${case1.spreadWidthM.toFixed(3)} × ${case1.spreadLengthM.toFixed(3)} = ${case1.spreadAreaM2.toFixed(3)} m²，PL1 = ${case1.liveLoadKpa.toFixed(2)} kPa，P_total,1 = ${case1.totalPressureKpa.toFixed(2)} kPa`, '2. 夯實機具活載重：'),
          body(`Δx1/D = ${case1.deflectionPct.toFixed(3)}% (Δx1 = ${case1.deflectionMm.toFixed(2)} mm) → ${case1.deflectionPass ? 'OK' : 'NG'}；σ1 = ${case1.hoopStressMpa.toFixed(2)} MPa → ${case1.hoopStressPass ? 'OK' : 'NG'}；Rw1 = ${case1.buoyancyFactorRw.toFixed(4)}，B\'1 = ${case1.empiricalSupportBPrime.toFixed(4)}，qa1 = ${case1.allowableBucklingKpa.toFixed(2)} kPa → ${case1.bucklingPass ? 'OK' : 'NG'}`, '3. 變形、應力與挫屈檢核：'),
          body(
            minCover.minSafeCoverStep01M !== null
              ? `依規範由 0.3 m 起以 0.1 m 遞增反算，最小安全覆土厚度 Hmin = ${minCover.minSafeCoverStep01M.toFixed(1)} m（0.05 m 細化反算為 ${minCover.minSafeCoverPreciseM?.toFixed(2)} m）。${shared.peakingRisk ? '【注意】D/t > 120 建議設置管內米字撐（Stulling）。' : 'D/t ≤ 120，管側夯實隆起風險可控。'}`
              : '於搜尋範圍內無滿足檢核之最小覆土厚度，建議強化回填壓實或加厚管壁。',
            '4. Peaking 與最小安全覆土反算：'
          ),

          heading('四、工況二（完工通車車輛經過階段）計算明細'),
          body(`Pd2 = γ·H2 = ${input.soilUnitWeightKNm3} × ${case2.coverDepthM.toFixed(2)} = ${case2.deadLoadKpa.toFixed(2)} kPa`, '1. 最終覆土靜載重：'),
          body(`IM = ${case2.impactFactorIM.toFixed(4)} (${case2.impactFactorPct.toFixed(2)}%)；b_spread = ${case2.spreadWidthM.toFixed(3)} m，l_spread = ${case2.spreadLengthM.toFixed(3)} m；${case2.isOverlapping ? `同軸左右輪重疊（b_total = ${case2.effectiveTotalWidthM.toFixed(3)} m，採 2Pw）` : '無重疊（單側輪組 Pw）'}；PL2 = ${case2.liveLoadKpa.toFixed(2)} kPa，P_total,2 = ${case2.totalPressureKpa.toFixed(2)} kPa`, '2. AASHTO 車輛活載重：'),
          body(`長期滯後係數 DL2 = ${input.deflectionLag2}（僅乘於 Pd2）：Δx2/D = ${case2.deflectionPct.toFixed(3)}% (Δx2 = ${case2.deflectionMm.toFixed(2)} mm) → ${case2.deflectionPass ? 'OK' : 'NG'}；σ2 = ${case2.hoopStressMpa.toFixed(2)} MPa → ${case2.hoopStressPass ? 'OK' : 'NG'}；Rw2 = ${case2.buoyancyFactorRw.toFixed(4)}，B\'2 = ${case2.empiricalSupportBPrime.toFixed(4)}，qa2 = ${case2.allowableBucklingKpa.toFixed(2)} kPa → ${case2.bucklingPass ? 'OK' : 'NG'}`, '3. 長期變形、應力與挫屈檢核：'),

          heading('五、綜合結論與施工建議'),
          body(
            result.overallPass
              ? '雙工況所有檢核項目（徑向變形率、管壁環向壓應力、環向挫屈穩定）均符合 AWWA M11 與 AASHTO LRFD 規範要求，結構安全無虞。'
              : '檢核結果存在未通過項目（NG），請依下方警示調整覆土厚度、管側壓實度（E\'）、鋼管壁厚或施工夯實機具。',
            '總體判定：'
          ),
          ...result.warnings.map((w) => body(w, '• ')),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFilename(input.projectName)}_埋地鋼管計算書.docx`);
}
