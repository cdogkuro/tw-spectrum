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
import { APP_VERSION } from '../../../config/version';
import {
  EngineeringPdfComposer,
  escapeXml,
  sanitizeFileName,
  svgStringToHiResPng,
  triggerFileDownload,
  type HiResImageAsset,
  type PdfCellAlign,
} from '../../../utils/hiresReportEngine';
import {
  formatForce,
  formatMoment,
  getSteelDesignCodeLabel,
  getSteelDesignCodeShortLabel,
  KN_PER_TF,
} from '../engine/steelDesignEngine';
import type {
  SteelBasePlateResult,
  SteelCheckItem,
  SteelConnectionResult,
  SteelDesignModel,
  SteelMemberResult,
  SteelRbsResult,
} from '../types/steel';

const FONT = 'Microsoft JhengHei';
const MONO = 'Consolas';

function buildMemberChartsSvg(
  model: SteelDesignModel,
  res: SteelMemberResult
): string {
  const W = 860;
  const H = 360;
  const scaleF = model.unitSystem === 'tf-m' ? 1 / KN_PER_TF : 1;
  const unitF = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const unitM = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';

  const padT = 56;
  const padB = 46;
  const plotH = H - padT - padB;
  const lX = 68;
  const lW = 340;
  const rX = 486;
  const rW = 340;

  const maxM = Math.max(res.mcxKNm, Math.abs(model.member.muxKNm) * 1.15, 10) * scaleF;
  const maxP = Math.max(res.pcKN, Math.abs(model.member.puKN) * 1.15, 10) * scaleF;
  const sx1 = (m: number) => lX + (m / maxM) * lW;
  const sy1 = (p: number) => padT + plotH - (p / maxP) * plotH;

  const pmPts = res.pmCurve
    .map((pt) => `${sx1(pt.mxKNm * scaleF).toFixed(1)},${sy1(pt.pKN * scaleF).toFixed(1)}`)
    .join(' ');
  const demX1 = sx1(Math.abs(model.member.muxKNm) * scaleF);
  const demY1 = sy1(Math.abs(model.member.puKN) * scaleF);

  const maxLb = Math.max(res.ltbCurve[res.ltbCurve.length - 1]?.lbM ?? 6, 1);
  const maxMc = Math.max(...res.ltbCurve.map((p) => p.mcKNm), Math.abs(model.member.muxKNm) * 1.15, 10) * scaleF * 1.08;
  const sx2 = (lb: number) => rX + (lb / maxLb) * rW;
  const sy2 = (mc: number) => padT + plotH - (mc / maxMc) * plotH;

  const ltbPts = res.ltbCurve
    .map((p) => `${sx2(p.lbM).toFixed(1)},${sy2(p.mcKNm * scaleF).toFixed(1)}`)
    .join(' ');
  const demX2 = sx2(Math.min(model.member.lbM, maxLb));
  const demY2 = sy2(Math.abs(model.member.muxKNm) * scaleF);

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <rect x="12" y="10" width="${W - 24}" height="${H - 20}" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>
  <text x="28" y="34" font-size="13" font-weight="700" fill="#0F172A" font-family="'Microsoft JhengHei',sans-serif">
    ${escapeXml(`鋼構構件檢核圖表：${res.section.name} (${res.material.id} · ${model.designMethod})`)}
  </text>
  <text x="${W - 28}" y="34" text-anchor="end" font-size="12" font-weight="700" fill="${res.overallPass ? '#059669' : '#DC2626'}" font-family="'Consolas',monospace">
    PMM=${res.pmmRatio.toFixed(3)} · ${res.overallPass ? 'PASS' : 'NG'}
  </text>

  <rect x="${lX}" y="${padT}" width="${lW}" height="${plotH}" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1"/>
  <polyline points="${pmPts}" fill="none" stroke="#2563EB" stroke-width="2.4"/>
  <line x1="${lX}" y1="${padT + plotH}" x2="${demX1.toFixed(1)}" y2="${demY1.toFixed(1)}" stroke="${res.pmmRatio <= 1 ? '#059669' : '#DC2626'}" stroke-dasharray="4 3" stroke-width="1.3"/>
  <circle cx="${demX1.toFixed(1)}" cy="${demY1.toFixed(1)}" r="5" fill="${res.pmmRatio <= 1 ? '#059669' : '#DC2626'}"/>
  <text x="${lX + lW / 2}" y="${H - 16}" text-anchor="middle" font-size="11" fill="#334155" font-family="'Microsoft JhengHei',sans-serif">P-Mx 壓彎互制包絡圖 (${unitM} / ${unitF})</text>
  <text x="${lX - 6}" y="${padT + 8}" text-anchor="end" font-size="9.5" fill="#475569" font-family="'Consolas',monospace">${maxP.toFixed(0)}</text>
  <text x="${lX + lW}" y="${padT + plotH + 15}" text-anchor="end" font-size="9.5" fill="#475569" font-family="'Consolas',monospace">${maxM.toFixed(0)}</text>

  <rect x="${rX}" y="${padT}" width="${rW}" height="${plotH}" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1"/>
  <line x1="${sx2(Math.min(res.lpM, maxLb)).toFixed(1)}" y1="${padT}" x2="${sx2(Math.min(res.lpM, maxLb)).toFixed(1)}" y2="${padT + plotH}" stroke="#059669" stroke-dasharray="3 3" stroke-width="1.2"/>
  <line x1="${sx2(Math.min(res.lrM, maxLb)).toFixed(1)}" y1="${padT}" x2="${sx2(Math.min(res.lrM, maxLb)).toFixed(1)}" y2="${padT + plotH}" stroke="#D97706" stroke-dasharray="3 3" stroke-width="1.2"/>
  <polyline points="${ltbPts}" fill="none" stroke="#2563EB" stroke-width="2.4"/>
  <circle cx="${demX2.toFixed(1)}" cy="${demY2.toFixed(1)}" r="5" fill="${res.flexXRatio <= 1 ? '#059669' : '#DC2626'}"/>
  <text x="${rX + rW / 2}" y="${H - 16}" text-anchor="middle" font-size="11" fill="#334155" font-family="'Microsoft JhengHei',sans-serif">LTB 側向扭轉挫屈曲線 (Lp=${res.lpM.toFixed(2)}m, Lr=${res.lrM.toFixed(2)}m)</text>
  <text x="${rX - 6}" y="${padT + 8}" text-anchor="end" font-size="9.5" fill="#475569" font-family="'Consolas',monospace">${maxMc.toFixed(0)}</text>
  <text x="${rX + rW}" y="${padT + plotH + 15}" text-anchor="end" font-size="9.5" fill="#475569" font-family="'Consolas',monospace">${maxLb.toFixed(1)}m</text>
</svg>`.trim();
}

function makeDocxTable(headers: string[], rows: string[][]): Table {
  const border = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: 'CBD5E1',
  };
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (text) =>
        new TableCell({
          shading: { type: ShadingType.SOLID, color: '0F172A', fill: '0F172A' },
          borders: { top: border, bottom: border, left: border, right: border },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text, bold: true, color: 'FFFFFF', size: 18, font: FONT }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (cells, idx) =>
      new TableRow({
        children: cells.map(
          (val, cIdx) =>
            new TableCell({
              shading:
                idx % 2 === 1
                  ? { type: ShadingType.SOLID, color: 'F8FAFC', fill: 'F8FAFC' }
                  : undefined,
              borders: { top: border, bottom: border, left: border, right: border },
              children: [
                new Paragraph({
                  alignment: cIdx >= 3 ? AlignmentType.CENTER : AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: val,
                      size: 18,
                      font: cIdx >= 2 ? MONO : FONT,
                      bold: val === 'OK' || val === 'NG',
                      color: val === 'NG' ? 'DC2626' : val === 'OK' ? '059669' : '1E293B',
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

function checksToRows(checks: SteelCheckItem[]): string[][] {
  return checks.map((ck) => [
    ck.title,
    ck.codeRef,
    `${ck.demand} / ${ck.capacity}`,
    ck.ratio.toFixed(3),
    ck.pass ? 'OK' : 'NG',
  ]);
}

async function renderMemberChartAsset(
  model: SteelDesignModel,
  memberRes: SteelMemberResult
): Promise<HiResImageAsset | null> {
  try {
    const svg = buildMemberChartsSvg(model, memberRes);
    return await svgStringToHiResPng(svg, {
      title: '構件 P-Mx 壓彎互制包絡圖與 LTB 挫屈強度曲線',
      logicalWidth: 860,
      logicalHeight: 360,
      displayWidth: 560,
      scale: 3,
      backgroundColor: '#FFFFFF',
    });
  } catch {
    return null;
  }
}

export async function exportSteelWordReport(
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  projectName: string
): Promise<void> {
  const chartAsset = await renderMemberChartAsset(model, memberRes);
  const title = (projectName || model.title || '鋼構造構件與抗彎接頭設計計算書').trim();

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [
        new TextRun({
          text: '鋼構造構件與抗彎接頭設計計算書',
          bold: true,
          size: 32,
          font: FONT,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `專案名稱：${title}  |  規範：${getSteelDesignCodeLabel(model.designCode)}  |  設計法：${model.designMethod}  |  單位制：${model.unitSystem}  |  系統版本：${APP_VERSION}`,
          size: 20,
          font: FONT,
          color: '475569',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 200, after: 120 },
      children: [
        new TextRun({
          text: `一、構件壓彎雙軸互制 (PMM) 與側向扭轉挫屈 (LTB) 檢核（${memberRes.section.name} · ${memberRes.material.id}）`,
          bold: true,
          size: 24,
          font: FONT,
        }),
      ],
    }),
    makeDocxTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
      checksToRows(memberRes.checks)
    ),
  ];

  if (chartAsset) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 180, after: 180 },
        children: [
          new ImageRun({
            data: chartAsset.bytes,
            transformation: { width: chartAsset.width, height: chartAsset.height },
            type: 'png',
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 220, after: 120 },
      children: [
        new TextRun({
          text: `二、梁柱抗彎剛接檢核（${model.rbs.connectionType === 'RBS' ? 'RBS 削骨式' : 'WUF-W'}：梁 ${rbsRes.beamSection.name} / 柱 ${rbsRes.colSection.name}）`,
          bold: true,
          size: 24,
          font: FONT,
        }),
      ],
    }),
    makeDocxTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
      checksToRows(rbsRes.checks)
    ),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 220, after: 120 },
      children: [
        new TextRun({
          text: `三、剪力接合、高強度螺栓群與角焊道檢核（${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id}）`,
          bold: true,
          size: 24,
          font: FONT,
        }),
      ],
    }),
    makeDocxTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
      checksToRows(connRes.checks)
    ),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 220, after: 120 },
      children: [
        new TextRun({
          text: `四、柱底板與基礎錨栓設計檢核（${bpRes.colSection.name} · ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm}mm）`,
          bold: true,
          size: 24,
          font: FONT,
        }),
      ],
    }),
    makeDocxTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
      checksToRows(bpRes.checks)
    )
  );

  const doc = new Document({
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(doc);
  triggerFileDownload(blob, `${sanitizeFileName(title, '鋼構造設計計算書')}_${model.designMethod}.docx`);
}

export async function exportSteelPdfReport(
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  projectName: string
): Promise<void> {
  await EngineeringPdfComposer.waitForFonts();
  const title = (projectName || model.title || '鋼構造構件與抗彎接頭設計計算書').trim();
  const chartAsset = await renderMemberChartAsset(model, memberRes);

  const composer = new EngineeringPdfComposer({
    docTitle: title,
    headerRightText: '鋼構造構件與抗彎接頭設計計算書',
    footerLeftText: '模組 07 鋼構造構件與抗彎接頭檢核系統（台灣鋼構造建築物鋼結構設計技術規範）',
    appVersion: APP_VERSION,
  });

  composer.drawCoverHeader(
    title,
    `規範：${getSteelDesignCodeShortLabel(model.designCode)} · 設計法：${model.designMethod} · 單位制：${model.unitSystem} · 構件：${memberRes.section.name} (${memberRes.material.id})`,
    [
      {
        label: '構件 PMM 互制比',
        value: `${memberRes.pmmRatio.toFixed(3)} ${memberRes.overallPass ? 'OK' : 'NG'}`,
        sub: `${memberRes.pmmFormula} · ${memberRes.ltbZone}`,
        accent: memberRes.overallPass ? 'emerald' : 'rose',
      },
      {
        label: '梁柱剛接 SCWB',
        value: `${rbsRes.scwbRatio.toFixed(2)} ${rbsRes.scwbOk ? '≥ 1.0' : '< 1.0'}`,
        sub: `${model.rbs.connectionType} · PZ=${rbsRes.pzRatio.toFixed(2)}`,
        accent: rbsRes.overallPass ? 'blue' : 'rose',
      },
      {
        label: '螺栓與焊道主控比',
        value: `${connRes.governingRatio.toFixed(3)} ${connRes.overallPass ? 'OK' : 'NG'}`,
        sub: `${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id}`,
        accent: connRes.overallPass ? 'navy' : 'rose',
      },
      {
        label: '柱底板需求厚度',
        value: `${bpRes.tpReqMm.toFixed(1)} / ${model.baseplate.plateThicknessMm} mm`,
        sub: `${bpRes.caseLabel}`,
        accent: bpRes.overallPass ? 'emerald' : 'amber',
      },
    ],
    'TAIWAN STEEL STRUCTURE DESIGN REPORT (LRFD / ASD · CH. 2–13 & CONCRETE CH. 17)'
  );

  const alignments: PdfCellAlign[] = ['left', 'left', 'left', 'right', 'center'];
  const colWidths = [2.2, 1.3, 3.0, 0.75, 0.65];

  composer.drawSectionTitle(`一、構件壓彎互制 (PMM) 與側向扭轉挫屈 (LTB) — ${memberRes.section.name}`);
  composer.drawParagraph(
    `設計載重：Pu = ${formatForce(model.member.puKN, model.unitSystem)}，Mux = ${formatMoment(model.member.muxKNm, model.unitSystem)}，Muy = ${formatMoment(model.member.muyKNm, model.unitSystem)}；LTB 分界長度 Lp = ${memberRes.lpM.toFixed(2)} m，Lr = ${memberRes.lrM.toFixed(2)} m，Lb = ${model.member.lbM.toFixed(2)} m。`,
    { size: 8.8 }
  );
  composer.drawTable(
    ['檢核項目', '規範依據', '需求 / 強度', 'D/C', '判定'],
    checksToRows(memberRes.checks),
    { alignments, colWidths, monoCols: [3], compact: true }
  );

  if (chartAsset) {
    await composer.drawChartImage(
      chartAsset,
      '圖 1：構件 P-Mx 壓彎互制包絡圖與 LTB 挫屈強度曲線（300 DPI）'
    );
  }

  composer.drawSectionTitle(`二、梁柱抗彎剛接 (${model.rbs.connectionType}) — 梁 ${rbsRes.beamSection.name} / 柱 ${rbsRes.colSection.name}`);
  composer.drawTable(
    ['檢核項目', '規範依據', '需求 / 強度', 'D/C', '判定'],
    checksToRows(rbsRes.checks),
    { alignments, colWidths, monoCols: [3], compact: true }
  );

  composer.drawSectionTitle(`三、剪力接合、高強度螺栓群與角焊道 (${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id})`);
  composer.drawTable(
    ['檢核項目', '規範依據', '需求 / 強度', 'D/C', '判定'],
    checksToRows(connRes.checks),
    { alignments, colWidths, monoCols: [3], compact: true }
  );

  composer.drawSectionTitle(`四、柱底板與基礎錨栓設計 (${bpRes.colSection.name} · ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm}mm)`);
  composer.drawTable(
    ['檢核項目', '規範依據', '需求 / 強度', 'D/C', '判定'],
    checksToRows(bpRes.checks),
    { alignments, colWidths, monoCols: [3], compact: true }
  );

  composer.save(`${sanitizeFileName(title, '鋼構造設計計算書')}_${model.designMethod}.pdf`);
}
