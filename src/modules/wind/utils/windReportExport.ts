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
} from '../../../utils/engineeringDocxEngine';
import {
  EngineeringPdfComposer,
  sanitizeFileName,
} from '../../../utils/hiresReportEngine';
import { ENCLOSURE_NAMES, TERRAIN_NAMES, TOPO_FEATURE_NAMES } from '../data/windCodeData';
import { KzCoefficient } from '../engine/windEngine';
import { downloadWindBlob } from '../storage/windStorage';
import type { WindCalculationResult, WindTableModel } from '../types/wind';
import { buildWindReportCharts } from './windChartSvg';
import { buildWindResultTables } from './windResultTables';

function makeHeading(text: string, pageBreakBefore = false): Paragraph {
  return buildChapterHeading(text, pageBreakBefore);
}

function makeBody(text: string, options?: { bold?: boolean; color?: string }): Paragraph {
  return new Paragraph({
    spacing: { before: 40, after: 80 },
    children: [
      new TextRun({
        text,
        size: 20,
        bold: options?.bold,
        color: options?.color ?? '1E293B',
        font: 'Microsoft JhengHei',
      }),
    ],
  });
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
          shading: { type: ShadingType.CLEAR, fill: '1E3A8A' },
          margins: { top: 70, bottom: 70, left: 80, right: 80 },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  size: 18,
                  color: 'FFFFFF',
                  font: 'Microsoft JhengHei',
                }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (r, idx) =>
      new TableRow({
        children: r.map(
          (cellText) =>
            new TableCell({
              borders,
              shading:
                idx % 2 === 1 ? { type: ShadingType.CLEAR, fill: 'F8FAFC' } : undefined,
              margins: { top: 55, bottom: 55, left: 80, right: 80 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: cellText,
                      size: 18,
                      color: '0F172A',
                      font: 'Microsoft JhengHei',
                    }),
                  ],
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

function fmt(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '不適用';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function exportWindTableCsv(table: WindTableModel, projectName: string): void {
  const escapeCsv = (cell: string) => {
    const clean = cell.replace(/\r?\n/g, ' ');
    return /[",\n]/.test(clean) ? `"${clean.replace(/"/g, '""')}"` : clean;
  };
  const headerLine = table.columns.map((c) => escapeCsv(c.heading)).join(',');
  const dataLines = table.rows.map((r) => r.map(escapeCsv).join(','));
  const csv = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
  const safeProj = (projectName || '風力計算').replace(/[\\/:*?"<>|]/g, '_');
  const safeTable = table.title.replace(/[\\/:*?"<>|]/g, '_');
  downloadWindBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeProj}_${safeTable}.csv`);
}

export async function exportWindWordReport(
  result: WindCalculationResult,
  projectName?: string
): Promise<void> {
  const titleName = projectName?.trim() || result.input.location || '建築物耐風設計計算書';
  const methodName =
    result.method === 'general'
      ? '一般法（建築物耐風設計規範 2.1～2.12 節）'
      : '低矮建築物簡化法（建築物耐風設計規範 2.13 節）';
  const today = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const inp = result.input;
  const xShearTf = result.base_shear_D / 1000;
  const xMomTfM = result.overturning_moment_D / 1000;
  const yShearTf =
    result.method === 'general'
      ? (result.directions?.orthogonal.base_shear_D ?? 0) / 1000
      : result.directions.orthogonal.base_shear_D / 1000;
  const charts = await buildWindReportCharts(result);

  const children: Array<Paragraph | Table> = [
    ...buildEngineeringCoverPage({
      classificationBadge: 'WIND LOAD CALCULATION BOOK · 建築物耐風設計計算書',
      documentCode: `WIND-${inp.terrain}-${result.method === 'general' ? 'GEN' : 'LOW'}`,
      projectName: titleName,
      title: '建築物耐風設計 — 結構設計風力計算報告書',
      subtitle: 'Taiwan Building Wind Code Structural Design Wind Force & Load Combination Calculation Book',
      designCode: `內政部《建築物耐風設計規範及解說》｜ ${methodName}`,
      overallStatus: result.applicable ? 'PASS' : 'INFO',
      overallStatusText: result.applicable
        ? '✓ 符合建築物耐風設計規範適用條件 (OK)'
        : '⚠ 含規範適用性注意事項（詳內文警示說明）',
      dateStr: today,
      kpis: [
        {
          label: '基本設計風速 V10(C)',
          value: `${inp.v10c.toFixed(1)} m/s`,
          subtext: `地況 ${inp.terrain} ｜ 用途係數 I = ${inp.I.toFixed(2)}`,
          tone: 'navy',
        },
        {
          label: 'X 向順風基底剪力 V_Dx',
          value: `${xShearTf.toFixed(2)} tf`,
          subtext: `${fmt(result.base_shear_D, 1)} kgf ｜ M_D = ${xMomTfM.toFixed(1)} tf·m`,
          tone: 'sky',
        },
        {
          label: 'Y 向順風基底剪力 V_Dy',
          value: `${yShearTf.toFixed(2)} tf`,
          subtext: `地形係數 Kzt(h) = ${result.Kzt_h.toFixed(3)}`,
          tone: 'pass',
        },
        {
          label: '規範適用性檢核',
          value: result.applicable ? '符合規範' : '含警示項',
          subtext: `尺寸 h×B×L = ${inp.h}×${inp.B}×${inp.L} m`,
          tone: result.applicable ? 'pass' : 'warn',
        },
      ],
      metadata: [
        { label: '工程名稱／地點', value: `${titleName} (${inp.location})` },
        { label: '設計分析方法', value: methodName },
        { label: '地況與密閉型式', value: `${TERRAIN_NAMES[inp.terrain]} / ${ENCLOSURE_NAMES[inp.enclosure]}` },
        { label: '建築物幾何尺寸', value: `h = ${inp.h} m, B = ${inp.B} m, L = ${inp.L} m (${inp.n_levels} 層)` },
        { label: '基本風速與用途', value: `V10(C) = ${inp.v10c.toFixed(1)} m/s, I = ${inp.I.toFixed(2)}` },
        { label: '軟體版本與日期', value: `${APP_VERSION} ｜ ${today}` },
      ],
      chapters: [
        { no: 'CH 01', title: '基本設計參數與地形加速係數 Kzt 推導', detail: '風速、地況、密閉性與地形係數公式推演' },
        { no: 'CH 02', title: '設計風速壓 q(z) 與陣風反應因子推導', detail: '垂直風速剖面 K(z)、紊流強度與陣風因子 G / Gf' },
        { no: 'CH 03', title: '順風、橫風、扭轉設計風力與載重組合', detail: '基底剪力、傾倒彎矩、屋頂女兒牆與 §2.12 組合式' },
        { no: 'CH 04', title: '高解析度耐風分析圖表與逐層數據附表', detail: '300 DPI 風力／剪力／傾倒力矩圖與逐層附表' },
      ],
      figures: charts.length > 0 ? charts.map((c, idx) => `圖 ${idx + 1}：${c.title}`) : ['結構設計風力分析附表'],
    }),
  ];

  if (!result.applicable) {
    children.push(
      makeBody(
        result.method === 'general' && !result.open_structure
          ? '⚠ 部分公式或輸入條件不適用。式 (2.1)/(2.2) 順風向結果仍照常計算；未輸出的橫風或扭轉項目須改採合理分析或風洞試驗。'
          : '⚠ 未完整滿足規範適用條件；報告中的可計算數值僅供檢核，不可直接作為最終設計值。',
        { bold: true, color: 'C2410C' }
      )
    );
  }
  children.push(makeHeading('一、基本設計參數'));
  const baseRows: string[][] = [
    ['基本設計風速 V₁₀(C)', `${inp.v10c.toFixed(1)} m/s（2.4 節）`],
    ['用途係數 I', `${inp.I}（表 2.1，2.5 節）`],
    ['地況種類', `${TERRAIN_NAMES[inp.terrain]}（2.3 節）`],
    ['建築物尺寸 h × B × L', `${inp.h} × ${inp.B} × ${inp.L} m`],
    ['封閉型式', ENCLOSURE_NAMES[inp.enclosure]],
  ];
  if (result.method === 'general') {
    baseRows.push(['內風壓係數 (GCpi)', `±${result.GCpi.toFixed(3)}（表 2.17，Ri=${result.Ri.toFixed(3)}）`]);
    baseRows.push([
      '牆面計算路徑',
      result.open_structure
        ? '式 (2.4) 開放式建築物設計風力'
        : result.calculation_method === 'simplified'
          ? '2.2 節解說公式'
          : '式 (2.1)/(2.2) 逐表面法',
    ]);
  }
  children.push(makeTable(['參數項目', '設定值與規範依據'], baseRows));

  children.push(makeHeading('二、地形係數 Kzt（式 2.8，表 2.3）'));
  if (result.topo) {
    const t = result.topo;
    children.push(
      makeTable(
        ['地形參數', '計算結果'],
        [
          ['地形種類', t.feature ? TOPO_FEATURE_NAMES[t.feature] : '—'],
          ['地形高度 H / 水平尺寸 Lh', `${inp.topo_H} m / ${inp.topo_Lh} m`],
          ['距頂端水平距離 x', `${inp.topo_x} m`],
          ['K₁ / K₂ / K₃（於 z=h）', `${t.K1.toFixed(3)} / ${t.K2.toFixed(3)} / ${t.K3.toFixed(3)}`],
          ['Kzt(h) = (1 + K₁K₂K₃)²', result.Kzt_h.toFixed(3)],
        ]
      )
    );
  } else {
    children.push(
      makeBody(
        `${inp.topo_feature ? '特殊地形適用條件未完整成立，本次未套用' : '平地地形'}，Kzt = ${result.Kzt_h.toFixed(3)}。`
      )
    );
  }

  if (result.method === 'general') {
    const kzH = KzCoefficient(inp.h, inp.terrain);
    children.push(
      makeHeading('三、風速壓 q(z) 與陣風反應因子推導（2.6～2.7 節）'),
      buildFormulaDerivationCard({
        stepBadge: 'STEP 3.1',
        title: '屋頂高度設計風速壓 q(h) 與地形加速係數 Kzt(h)',
        codeRef: '耐風規範 式 (2.6) & 式 (2.8)',
        eqNo: '(3-1)',
        formula: 'q(z) = 0.06 \\cdot K(z) \\cdot K_{zt}(z) \\cdot \\left[I \\cdot V_{10}(C)\\right]^{2}, \\quad K_{zt} = (1 + K_{1} K_{2} K_{3})^{2}',
        substitution: `q(h=${inp.h}\\text{ m}) = 0.06 \\times ${kzH.toFixed(4)} \\times ${result.Kzt_h.toFixed(3)} \\times (${inp.I.toFixed(2)} \\times ${inp.v10c.toFixed(1)})^{2} = ${result.q_h.toFixed(2)}\\text{ kgf/m}^{2}`,
        result: `設計屋頂風速壓 q(h) = ${result.q_h.toFixed(2)} kgf/m²（採用陣風反應因子 X向 ${result.G_type} = ${result.G.toFixed(3)} / Y向 ${result.G_type_orth} = ${result.G_orth.toFixed(3)}）`,
      }),
      buildSpacerParagraph(90)
    );
    const grX = result.gust_rigid;
    const grY = result.gust_rigid_orth;
    const gfX = result.gust_flexible;
    const gfY = result.gust_flexible_orth;
    const gustRows: string[][] = [
      [
        'X 向基本自然頻率 fn,X',
        `${result.fn.toFixed(3)} Hz → ${result.is_flexible ? '柔性建築物（fn < 1 Hz）' : '普通建築物（fn ≥ 1 Hz）'}`,
      ],
      [
        'Y 向基本自然頻率 fn,Y',
        `${result.fn_orth.toFixed(3)} Hz → ${result.is_flexible_orth ? '柔性建築物（fn < 1 Hz）' : '普通建築物（fn ≥ 1 Hz）'}`,
      ],
      ['等效結構高度 z̄', `${grX.zbar.toFixed(2)} m`],
      ['紊流強度 Iz̄（式 2.10） / 積分尺度 L̄z（式 2.12）', `${grX.Iz.toFixed(4)} / ${grX.Lz.toFixed(2)} m`],
      ['背景反應因子 Q（式 2.11，X 向 / Y 向）', `${grX.Q.toFixed(4)} / ${grY.Q.toFixed(4)}`],
      ['普通建築物陣風反應因子 G（式 2.9，X 向 / Y 向）', `${grX.G.toFixed(3)} / ${grY.G.toFixed(3)}（簡化保守值 1.880）`],
      ['每小時平均風速 V̄z̄（式 2.19）', `${gfX.Vz.toFixed(2)} m/s`],
      ['共振尖峰因子 gR（式 2.14，X 向 / Y 向）', `${gfX.gR.toFixed(4)} / ${gfY.gR.toFixed(4)}`],
      ['共振反應因子 R（式 2.15～2.18，X 向 / Y 向）', `${gfX.R.toFixed(4)} / ${gfY.R.toFixed(4)}`],
      ['柔性建築物陣風反應因子 Gf（式 2.13，X 向 / Y 向）', `${gfX.Gf.toFixed(3)} / ${gfY.Gf.toFixed(3)}`],
      [`X 向設計採用陣風反應因子 ${result.G_type}`, result.G.toFixed(3)],
      [`Y 向設計採用陣風反應因子 ${result.G_type_orth}`, result.G_orth.toFixed(3)],
    ];
    children.push(makeTable(['風速壓／陣風參數', '數值'], gustRows));

    if (result.open_structure && result.open_force) {
      const of = result.open_force;
      children.push(
        makeHeading('四、開放式建築物設計風力（式 2.4）'),
        makeTable(
          ['項目', '數值'],
          [
            ['風力係數 Cf（表 2.9～2.16）', of.Cf.toFixed(3)],
            ['特徵面積 Ac / 形心高度 zAc', `${of.Ac.toFixed(2)} m² / ${of.zAc.toFixed(2)} m`],
            ['風速壓 q(zAc) / 陣風因子 G', `${of.q_zAc.toFixed(2)} kgf/m² / ${of.G.toFixed(3)}`],
            ['設計風力 F = q·G·Cf·Ac', `${fmt(of.F, 1)} kgf（${fmt(of.F / 1000, 2)} tf）`],
          ]
        )
      );
    } else {
      children.push(
        makeHeading('四、基底設計風力彙整（順風、橫風、扭轉）'),
        makeTable(
          ['來風方向', '順風向底剪 V_D (kgf)', '傾倒彎矩 M_D (kgf-m)', '橫風向底剪 V_L (kgf)', '底部扭矩 T (kgf-m)'],
          [
            [
              'X 向來風（主向）',
              fmt(result.directions?.primary.base_shear_D, 1),
              fmt(result.directions?.primary.overturning_moment_D, 1),
              fmt(result.crosswind.base_shear_L, 1),
              fmt(result.torsion.base_torsion, 1),
            ],
            [
              'Y 向來風（正交）',
              fmt(result.directions?.orthogonal.base_shear_D, 1),
              fmt(result.directions?.orthogonal.overturning_moment_D, 1),
              fmt(result.crosswind_orthogonal?.base_shear_L, 1),
              fmt(result.torsion_orthogonal?.base_torsion, 1),
            ],
          ]
        )
      );

      if (result.roof) {
        children.push(makeHeading('五、屋頂與女兒牆設計風力'));
        const roofRows: string[][] = [];
        if (result.roof.type === '平屋頂') {
          roofRows.push(['平屋頂 Cp', result.roof.Cp.toFixed(3)]);
          roofRows.push([
            '控制鉛直力（正向下／負向上）',
            `${fmt(result.roof.governing.force_vertical, 1)} kgf（${fmt(result.roof.governing.force_vertical / 1000, 2)} tf）`,
          ]);
        } else {
          roofRows.push(['斜屋頂坡度 θ', `${result.roof.theta.toFixed(1)}°`]);
          roofRows.push([
            '垂直屋脊控制水平 / 鉛直力',
            `${fmt(result.roof.governing_perpendicular.force_horizontal, 1)} / ${fmt(result.roof.governing_perpendicular.force_vertical, 1)} kgf`,
          ]);
          roofRows.push([
            '平行屋脊控制鉛直力',
            `${fmt(result.roof.governing_parallel.force_vertical, 1)} kgf`,
          ]);
        }
        if (result.parapet) {
          roofRows.push([
            '屋頂女兒牆淨風力 Fp（式 2.3）',
            `${fmt(result.parapet.F_net, 1)} kgf（qp=${result.parapet.q_p.toFixed(2)} kgf/m²）`,
          ]);
        }
        children.push(makeTable(['屋頂／女兒牆項目', '計算結果'], roofRows));
      }
    }
  } else {
    const lowRiseRows: string[][] = [
      ['高度／地況係數 λ（表 2.23）', result.lambda.toFixed(4)],
      ['[I · V₁₀(C)]²', `${result.IV2.toFixed(2)} (m/s)²`],
      ['X 向順風底剪 V_D / 傾倒彎矩 M_D', `${fmt(result.base_shear_D, 1)} kgf / ${fmt(result.overturning_moment_D, 1)} kgf-m`],
      ['X 向橫風底剪 V_L（式 2.29）', `${fmt(result.crosswind.base_shear_L, 1)} kgf`],
      [
        'Y 向順風底剪 V_D / 傾倒彎矩 M_D',
        `${fmt(result.directions.orthogonal.base_shear_D, 1)} kgf / ${fmt(result.directions.orthogonal.overturning_moment_D, 1)} kgf-m`,
      ],
      ['Y 向橫風底剪 V_L（式 2.29）', `${fmt(result.crosswind_orthogonal.base_shear_L, 1)} kgf`],
      ['控制底部扭矩 T（式 2.30）', `${fmt(result.torsion.base_torsion, 1)} kgf-m（控制向：${result.torsion.controlling_direction ?? '—'}）`],
    ];
    if (result.roof.type === '平屋頂') {
      lowRiseRows.push(['平屋頂水平風力 / 鉛直向上 S_RP（式 2.26）', `0.0 kgf / ${fmt(result.roof.S_RP_uplift, 1)} kgf（向上）`]);
    } else {
      lowRiseRows.push([
        `斜屋頂係數 Cpc1 / Cpc2 / Cpc3（θ=${result.roof.theta.toFixed(1)}°，表 2.24）`,
        `${result.roof.Cpc1.toFixed(3)} / ${result.roof.Cpc2.toFixed(3)} / ${result.roof.Cpc3.toFixed(3)}`,
      ]);
      lowRiseRows.push([
        '斜屋頂垂直屋脊水平 / 鉛直 S_R（式 2.27）',
        `${fmt(result.roof.S_R_perp_h, 1)} / ${fmt(result.roof.S_R_perp_v, 1)} kgf`,
      ]);
      lowRiseRows.push(['斜屋頂平行屋脊鉛直 S_R（式 2.27）', `${fmt(result.roof.S_R_par_v, 1)} kgf`]);
    }
    if (result.parapet) {
      lowRiseRows.push([
        '屋頂女兒牆設計風力 S_pL（式 2.28）',
        `X 向 ${fmt(result.parapet.S_pL, 1)} kgf` +
          (result.parapet.S_pL_orth !== undefined ? ` / Y 向 ${fmt(result.parapet.S_pL_orth, 1)} kgf` : '') +
          `（h_p=${result.parapet.h_p.toFixed(2)} m, Kzt=${result.parapet.Kzt_hp.toFixed(3)}）`,
      ]);
    }
    children.push(
      makeHeading('三、低矮建築物簡化法設計風力（2.13 節）'),
      makeTable(['項目', '數值'], lowRiseRows)
    );
  }

  // 載重組合與說明／警告
  children.push(
    makeHeading('第 2.12 節載重組合公式與注意事項'),
    buildFormulaDerivationCard({
      stepBadge: 'COMB 2.12',
      title: '順風向、橫風向與扭轉向設計風力組合公式',
      codeRef: '耐風規範 §2.12',
      eqNo: '(2-12)',
      formula: 'W = \\bar{W}_{D} + \\sqrt{(\\hat{W}_{D} - \\bar{W}_{D})^{2} + (\\hat{W}_{L} + \\hat{W}_{T})^{2}}',
      substitution: 'W_{lin} = \\hat{W}_{D}\\left[\\frac{1}{1.128 G} + \\frac{0.7(1.128 G - 1)}{1.128 G}\\right] + 0.7(\\hat{W}_{L} + \\hat{W}_{T})',
      result: result.load_combinations.note,
    }),
    buildSpacerParagraph(80)
  );

  if (result.method === 'general' && result.notes.length > 0) {
    for (const note of result.notes) {
      children.push(makeBody(`• ${note}`));
    }
  }
  if (result.warnings.length > 0) {
    for (const w of result.warnings) {
      children.push(makeBody(`⚠ ${w}`, { color: 'C2410C' }));
    }
  }

  // 高解析度風力與剪力彎矩包絡圖表（300-DPI）
  if (charts.length > 0) {
    children.push(makeHeading('結構耐風分析高解析度圖表（300-DPI）', true));
    charts.forEach((chart, idx) => {
      children.push(
        ...buildEngineeringFigureFrame(
          chart,
          `圖 ${idx + 1}：${chart.title}`,
          chart.subtitle ?? '300 DPI 高解析工程向量圖',
          560,
        )
      );
    });
  }

  // 附錄完整表格
  const tables = buildWindResultTables(result);
  for (const tbl of tables) {
    if (tbl.rows.length === 0) continue;
    children.push(
      makeHeading(`附表：${tbl.title}`),
      makeTable(
        tbl.columns.map((c) => c.heading),
        tbl.rows
      ),
      makeBody(tbl.footer, { color: '475569' })
    );
  }

  const doc = new Document({
    creator: '結構工程計算平台 — 耐風設計模組',
    title: titleName,
    description: '建築物耐風設計風力計算報告書',
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 1020, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `耐風設計計算書 — ${titleName}`,
            `V10(C)=${inp.v10c.toFixed(1)} m/s ｜ 地況 ${inp.terrain}`,
          ),
        },
        footers: {
          default: buildEngineeringFooter(`建築物耐風設計規範及解說 ｜ ${today} ｜ ${APP_VERSION}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeFile = sanitizeFileName(titleName, '風力計算報告');
  downloadWindBlob(blob, `${safeFile}_風力計算報告.docx`);
}

/**
 * 匯出高解析度 300-DPI PDF 耐風設計計算書（含樓層風力剖面、剪力與傾倒力矩包絡圖及完整數據表）
 */
export async function exportWindPdfReport(
  result: WindCalculationResult,
  projectName?: string
): Promise<void> {
  await EngineeringPdfComposer.waitForFonts();
  const titleName = projectName?.trim() || result.input.location || '建築物耐風設計計算書';
  const methodName =
    result.method === 'general'
      ? '一般法（建築物耐風設計規範 2.1～2.12 節）'
      : '低矮建築物簡化法（建築物耐風設計規範 2.13 節）';

  const composer = new EngineeringPdfComposer({
    docTitle: titleName,
    headerRightText: '建築物耐風設計風力計算書',
    footerLeftText: '依內政部《建築物耐風設計規範及解說》核算 · 模組 02 耐風設計風力系統',
    appVersion: APP_VERSION,
  });

  const inp = result.input;
  const xShearTf = result.base_shear_D / 1000;
  const xMomTfM = result.overturning_moment_D / 1000;
  const yShearTf =
    result.method === 'general'
      ? (result.directions?.orthogonal.base_shear_D ?? 0) / 1000
      : result.directions.orthogonal.base_shear_D / 1000;

  composer.drawCoverHeader(
    `${titleName} — 耐風設計計算書`,
    `${methodName} ｜ ${inp.location} ｜ 地況 ${inp.terrain} ｜ h×B×L = ${inp.h}×${inp.B}×${inp.L} m`,
    [
      {
        label: '基本設計風速 V₁₀(C)',
        value: `${inp.v10c.toFixed(1)} m/s`,
        sub: `用途係數 I = ${inp.I.toFixed(2)}`,
        accent: 'navy',
      },
      {
        label: 'X 向順風基底剪力 V_Dx',
        value: `${xShearTf.toFixed(2)} tf`,
        sub: `${fmt(result.base_shear_D, 1)} kgf`,
        accent: 'blue',
      },
      {
        label: 'Y 向順風基底剪力 V_Dy',
        value: `${yShearTf.toFixed(2)} tf`,
        sub: `X 傾倒力矩 ${xMomTfM.toFixed(1)} tf-m`,
        accent: 'emerald',
      },
      {
        label: '規範適用性檢核',
        value: result.applicable ? '符合規範' : '含注意事項',
        sub: `總層數 ${inp.n_levels} 層 · Kzt(h)=${result.Kzt_h.toFixed(3)}`,
        accent: result.applicable ? 'emerald' : 'amber',
      },
    ],
    '模組 02 · 台灣建築物耐風設計風力計算系統'
  );

  // 一、基本參數
  composer.drawSectionTitle('一、工程基本資料與地形參數');
  composer.drawTable(
    ['參數項目', '設定數值', '參數項目', '設定數值'],
    [
      ['工程地點', inp.location, '基本風速 V₁₀(C)', `${inp.v10c.toFixed(1)} m/s`],
      ['用途係數 I', inp.I.toFixed(2), '地況分類', `${inp.terrain}（${TERRAIN_NAMES[inp.terrain]}）`],
      ['建築物尺寸 h×B×L', `${inp.h} × ${inp.B} × ${inp.L} m`, '樓層數 / 女兒牆高', `${inp.n_levels} 層 / ${inp.parapet_height} m`],
      ['密閉分類', ENCLOSURE_NAMES[inp.enclosure], '屋頂高度 K(h)', KzCoefficient(inp.h, inp.terrain).toFixed(4)],
      [
        '特殊地形加速 Kzt(h)',
        result.topo_applied && inp.topo_feature
          ? `${result.Kzt_h.toFixed(4)}（${TOPO_FEATURE_NAMES[inp.topo_feature]}）`
          : `${result.Kzt_h.toFixed(4)}（平地）`,
        '分析方法',
        result.method === 'general' ? '一般法（2.1～2.12 節）' : '低矮建築物簡化法（2.13 節）',
      ],
    ],
    { colWidths: [20, 30, 20, 30] }
  );

  // 二、高解析度風力與剪力彎矩圖表
  const charts = await buildWindReportCharts(result);
  if (charts.length > 0) {
    composer.drawSectionTitle('二、結構耐風分析高解析度圖表（300-DPI）');
    for (const chart of charts) {
      await composer.drawChartImage(chart, chart.title, chart.subtitle, 340);
    }
  }

  // 三、各方向控制設計風力與載重組合
  composer.drawSectionTitle('三、正交來風控制設計風力與 2.12 節載重組合');
  if (result.method === 'general') {
    composer.drawTable(
      ['風向', '順風底剪 V_D (kgf)', '順風傾倒力矩 M_D (kgf-m)', '橫風底剪 V_L (kgf)', '扭轉底扭矩 T (kgf-m)'],
      [
        [
          'X 向（主向）',
          fmt(result.base_shear_D, 1),
          fmt(result.overturning_moment_D, 1),
          fmt(result.crosswind.base_shear_L, 1),
          fmt(result.torsion.base_torsion, 1),
        ],
        [
          'Y 向（正交向）',
          fmt(result.directions?.orthogonal.base_shear_D, 1),
          fmt(result.directions?.orthogonal.overturning_moment_D, 1),
          fmt(result.crosswind_orthogonal?.base_shear_L, 1),
          fmt(result.torsion_orthogonal?.base_torsion, 1),
        ],
      ],
      { monoCols: [1, 2, 3, 4], alignments: ['left', 'right', 'right', 'right', 'right'] }
    );
  } else {
    composer.drawTable(
      ['風向', '順風底剪 V_D (kgf)', '順風傾倒力矩 M_D (kgf-m)', '橫風底剪 V_L (kgf)', '控制底扭矩 T (kgf-m)'],
      [
        [
          'X 向（主向）',
          fmt(result.base_shear_D, 1),
          fmt(result.overturning_moment_D, 1),
          fmt(result.crosswind.base_shear_L, 1),
          fmt(result.torsion.base_torsion, 1),
        ],
        [
          'Y 向（正交向）',
          fmt(result.directions.orthogonal.base_shear_D, 1),
          fmt(result.directions.orthogonal.overturning_moment_D, 1),
          fmt(result.crosswind_orthogonal.base_shear_L, 1),
          fmt(result.torsion_orthogonal.base_torsion, 1),
        ],
      ],
      { monoCols: [1, 2, 3, 4], alignments: ['left', 'right', 'right', 'right', 'right'] }
    );
  }

  composer.drawFormulaBox(
    '精確式：W = W̄_D + √[(Ŵ_D − W̄_D)² + (Ŵ_L + Ŵ_T)²]\n線性化式：W = Ŵ_D·[1/(1.128G) + 0.7(1.128G − 1)/(1.128G)] + 0.7(Ŵ_L + Ŵ_T)',
    '建築物耐風設計規範第 2.12 節風力組合式'
  );
  composer.drawParagraph(result.load_combinations.note);

  if (result.warnings.length > 0) {
    composer.drawCallout('規範適用性與檢核注意事項', result.warnings, 'warning');
  }

  // 四、完整數據附表
  const tables = buildWindResultTables(result);
  if (tables.length > 0) {
    composer.drawSectionTitle('四、逐層設計風力、剪力與傾倒力矩完整附表', true);
    for (const tbl of tables) {
      if (tbl.rows.length === 0) continue;
      composer.drawSubTitle(tbl.title);
      composer.drawTable(
        tbl.columns.map((c) => c.heading),
        tbl.rows,
        {
          alignments: tbl.columns.map((c) => c.align),
          monoCols: tbl.columns
            .map((c, idx) => (c.align === 'right' ? idx : -1))
            .filter((idx) => idx >= 0),
          compact: tbl.columns.length >= 6,
        }
      );
      if (tbl.footer) {
        composer.drawParagraph(tbl.footer, { size: 8.2, color: '#64748B' });
      }
    }
  }

  const safeFile = sanitizeFileName(titleName, '風力計算書');
  composer.save(`${safeFile}_風力計算書.pdf`);
}
