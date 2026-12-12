import { APP_VERSION } from '../../../config/version';
import {
  EngineeringPdfComposer,
  bytesToPngDataUrl,
  sanitizeFileName,
} from '../../../utils/hiresReportEngine';
import {
  buildFrameWordPreview,
  type FrameWordExportOptions,
  type FrameWordPreviewResult,
} from './exportFrameWord';

/**
 * Exports the Module 03 Structural Analysis Calculation Book as a crisp 300-DPI A4 PDF (.pdf),
 * synchronized 100% with the Word (.docx) document structure, including all selected methods,
 * high-resolution BMD/SFD/AFD/Deformed diagrams, step derivations, and Influence Line charts.
 */
export async function exportFramePdfReport(
  options: FrameWordExportOptions,
  cachedPreview?: FrameWordPreviewResult
): Promise<string> {
  await EngineeringPdfComposer.waitForFonts();

  const preview = cachedPreview ?? (await buildFrameWordPreview(options));
  const titleName = preview.title || options.documentTitle || options.result.model.title || '平面結構學計算書';
  const fUnit = options.result.model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = options.result.model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const sc = options.result.staticCheck;

  const composer = new EngineeringPdfComposer({
    docTitle: titleName,
    headerRightText: '平面結構學解題與影響線分析計算書',
    footerLeftText: '模組 03 平面結構學解題系統（300-DPI 高解析度計算書）',
    appVersion: APP_VERSION,
  });

  // Extract subtitle if present
  const subtitleBlock = preview.blocks.find((b) => b.kind === 'subtitle');
  const subtitleText =
    subtitleBlock && subtitleBlock.kind === 'subtitle'
      ? subtitleBlock.text
      : `涵蓋解法：${preview.selectedLabels || '結構分析總表'}`;

  composer.drawCoverHeader(
    titleName,
    subtitleText,
    [
      {
        label: '靜不定度 / 自由度',
        value: `SI = ${sc.staticIndeterminacy} / DOF = ${sc.freeDofCount}`,
        sub: sc.staticIndeterminacy <= 0 ? '靜定結構' : `${sc.staticIndeterminacy} 次靜不定結構`,
        accent: 'navy',
      },
      {
        label: '節點數 / 桿件數',
        value: `${options.result.model.nodes.length} 點 / ${options.result.model.members.length} 桿`,
        sub: options.result.truss.applicable ? '平面桁架系統' : '平面剛架／連續梁',
        accent: 'blue',
      },
      {
        label: '靜力平衡檢核',
        value: `ΣFy = ${sc.sumFy.toFixed(4)} ${fUnit}`,
        sub: `ΣFx=${sc.sumFx.toFixed(4)} · ΣMz=${sc.sumMz.toFixed(4)} ${mUnit}`,
        accent: 'emerald',
      },
      {
        label: '納入高解析附圖',
        value: `${preview.blocks.filter((b) => b.kind === 'image').length} 張圖表`,
        sub: options.includeInfluenceLines ? '含結構內力圖與影響線' : '300-DPI 結構力學圖表',
        accent: 'violet',
      },
    ],
    '模組 03 · 平面結構學解題與影響線分析系統'
  );

  for (const block of preview.blocks) {
    switch (block.kind) {
      case 'title':
      case 'subtitle':
        // Already rendered in Cover Header
        break;
      case 'h1':
        composer.drawSectionTitle(block.text, Boolean(block.pageBreakBefore));
        break;
      case 'h2':
        composer.drawSubTitle(block.text);
        break;
      case 'body':
        composer.drawParagraph(block.text, {
          bold: block.bold,
          color: block.color ? `#${block.color.replace(/^#/, '')}` : undefined,
          indent: block.indent ? Math.min(28, Math.round(block.indent / 20)) : 0,
        });
        break;
      case 'formula':
        composer.drawFormulaBox(block.text, block.label);
        break;
      case 'warning':
        composer.drawCallout('注意事項', [block.text], 'warning');
        break;
      case 'callout':
        composer.drawCallout(
          block.variant === 'warning' ? '提示與警語' : '解析說明',
          [block.text],
          block.variant === 'warning' ? 'warning' : 'info'
        );
        break;
      case 'table':
        composer.drawTable(block.headers, block.rows, {
          compact: block.headers.length >= 6,
        });
        break;
      case 'image': {
        const dataUrl = bytesToPngDataUrl(block.data);
        await composer.drawChartImage(
          { dataUrl, width: block.width, height: block.height },
          block.title,
          undefined,
          355
        );
        break;
      }
      case 'footer':
        composer.drawParagraph(block.text, { size: 8.2, color: '#64748B' });
        break;
    }
  }

  const baseName = preview.fileName.replace(/\.docx$/i, '');
  const pdfFileName = `${sanitizeFileName(baseName, '平面結構學計算書')}.pdf`;
  composer.save(pdfFileName);
  return pdfFileName;
}
