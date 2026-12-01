import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  DEFAULT_VERSION_INFO_CONTENT,
  type VersionInfoContent,
} from '../config/version';
import {
  DEFAULT_USER_MANUAL_CONTENT,
  type UserManualContent,
} from '../config/userManualDefaults';

const FONT_PRIMARY = 'Microsoft JhengHei';
const COLOR_NAVY = '0F294A';
const COLOR_BLUE = '1D4ED8';
const COLOR_TEXT = '1E293B';
const COLOR_MUTED = '475569';
const COLOR_BORDER = 'CBD5E1';
const COLOR_HEADER_BG = 'EFF6FF';
const COLOR_CALLOUT_BG = 'F8FAFC';

function makeChapterHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 340, after: 140 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 8, color: COLOR_BLUE },
    },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 28,
        color: COLOR_NAVY,
        font: FONT_PRIMARY,
      }),
    ],
  });
}

function makeSubHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 220, after: 90 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 23,
        color: COLOR_BLUE,
        font: FONT_PRIMARY,
      }),
    ],
  });
}

function makeParagraph(
  text: string,
  opts?: { bold?: boolean; color?: string; spaceAfter?: number }
): Paragraph {
  return new Paragraph({
    spacing: { before: 40, after: opts?.spaceAfter ?? 90, line: 320 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold ?? false,
        size: 21,
        color: opts?.color ?? COLOR_TEXT,
        font: FONT_PRIMARY,
      }),
    ],
  });
}

function makeBullet(lead: string, detail: string): Paragraph {
  const children: TextRun[] = [
    new TextRun({
      text: '•  ',
      bold: true,
      size: 21,
      color: COLOR_BLUE,
      font: FONT_PRIMARY,
    }),
  ];
  if (lead) {
    children.push(
      new TextRun({
        text: lead,
        bold: true,
        size: 21,
        color: COLOR_NAVY,
        font: FONT_PRIMARY,
      })
    );
  }
  if (detail) {
    children.push(
      new TextRun({
        text: detail,
        size: 21,
        color: COLOR_TEXT,
        font: FONT_PRIMARY,
      })
    );
  }
  return new Paragraph({
    spacing: { before: 30, after: 65, line: 310 },
    indent: { left: 360, hanging: 220 },
    children,
  });
}

function makeStep(stepLabel: string, title: string, detail: string): Paragraph {
  const children: TextRun[] = [
    new TextRun({
      text: `${stepLabel} `,
      bold: true,
      size: 21,
      color: COLOR_BLUE,
      font: FONT_PRIMARY,
    }),
  ];
  if (title) {
    children.push(
      new TextRun({
        text: detail ? `${title}：` : title,
        bold: true,
        size: 21,
        color: COLOR_NAVY,
        font: FONT_PRIMARY,
      })
    );
  }
  if (detail) {
    children.push(
      new TextRun({
        text: detail,
        size: 21,
        color: COLOR_TEXT,
        font: FONT_PRIMARY,
      })
    );
  }
  return new Paragraph({
    spacing: { before: 40, after: 75, line: 310 },
    indent: { left: 420, hanging: 420 },
    children,
  });
}

function makeCallout(title: string, body: string): Table {
  const cellChildren: Paragraph[] = [];
  if (title) {
    cellChildren.push(
      new Paragraph({
        spacing: { before: 0, after: body ? 50 : 0 },
        children: [
          new TextRun({
            text: title,
            bold: true,
            size: 21,
            color: COLOR_NAVY,
            font: FONT_PRIMARY,
          }),
        ],
      })
    );
  }
  if (body) {
    cellChildren.push(
      new Paragraph({
        spacing: { before: 0, after: 0, line: 300 },
        children: [
          new TextRun({
            text: body,
            size: 20,
            color: COLOR_MUTED,
            font: FONT_PRIMARY,
          }),
        ],
      })
    );
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLOR_CALLOUT_BG },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              left: { style: BorderStyle.SINGLE, size: 24, color: COLOR_BLUE },
            },
            margins: { top: 120, bottom: 120, left: 180, right: 160 },
            children: cellChildren,
          }),
        ],
      }),
    ],
  });
}

function makeInfoTable(headers: string[], rows: string[][]): Table {
  const border = { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER };
  const borders = { top: border, bottom: border, left: border, right: border };

  const colCount = headers.length;
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          borders,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLOR_HEADER_BG },
          margins: { top: 90, bottom: 90, left: 120, right: 120 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  size: 20,
                  color: COLOR_NAVY,
                  font: FONT_PRIMARY,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map((rawCells) => {
    const cells = Array.from({ length: colCount }, (_, i) => rawCells[i] ?? '');
    return new TableRow({
      children: cells.map(
        (val, idx) =>
          new TableCell({
            borders,
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0, line: 280 },
                children: [
                  new TextRun({
                    text: val,
                    bold: idx === 0,
                    size: 19,
                    color: idx === 0 ? COLOR_NAVY : COLOR_TEXT,
                    font: FONT_PRIMARY,
                  }),
                ],
              }),
            ],
          })
      ),
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

function makeSpacer(): Paragraph {
  return new Paragraph({ spacing: { before: 0, after: 100 }, text: '' });
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isMarkdownDividerRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitLeadDetail(content: string): { lead: string; detail: string } {
  const zhIdx = content.indexOf('：');
  const enIdx = content.indexOf(': ');
  if (zhIdx > 0 && (enIdx < 0 || zhIdx < enIdx)) {
    return {
      lead: content.slice(0, zhIdx + 1),
      detail: content.slice(zhIdx + 1).trim(),
    };
  }
  if (enIdx > 0) {
    return {
      lead: `${content.slice(0, enIdx)}：`,
      detail: content.slice(enIdx + 2).trim(),
    };
  }
  return { lead: '', detail: content };
}

/** 將章節純文字結構語法解析為排版精美之 Word 段落與表格 */
function parseChapterBodyToDocxElements(body: string): Array<Paragraph | Table> {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const elements: Array<Paragraph | Table> = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      i += 1;
      continue;
    }

    // Markdown-style Pipe Table block
    if (line.startsWith('|') && line.endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length) {
        const candidate = lines[i].trim();
        if (candidate.startsWith('|') && candidate.endsWith('|')) {
          tableLines.push(candidate);
          i += 1;
        } else {
          break;
        }
      }
      const parsedRows = tableLines.map(parseTableRow).filter((r) => !isMarkdownDividerRow(r));
      if (parsedRows.length >= 2) {
        elements.push(makeInfoTable(parsedRows[0], parsedRows.slice(1)));
        elements.push(makeSpacer());
      } else if (parsedRows.length === 1) {
        elements.push(makeParagraph(parsedRows[0].join(' · ')));
      }
      continue;
    }

    // Subheading: ### Title or ## Title
    if (line.startsWith('### ') || line.startsWith('## ')) {
      elements.push(makeSubHeading(line.replace(/^#{2,3}\s+/, '').trim()));
      i += 1;
      continue;
    }

    // Callout Box: > Title｜Body or > Body
    if (line.startsWith('> ')) {
      const content = line.slice(2).trim();
      const splitPipe = content.indexOf('｜');
      const splitAsciiPipe = content.indexOf(' | ');
      if (splitPipe > 0) {
        elements.push(
          makeCallout(content.slice(0, splitPipe).trim(), content.slice(splitPipe + 1).trim())
        );
      } else if (splitAsciiPipe > 0) {
        elements.push(
          makeCallout(
            content.slice(0, splitAsciiPipe).trim(),
            content.slice(splitAsciiPipe + 3).trim()
          )
        );
      } else {
        elements.push(makeCallout('提示說明', content));
      }
      elements.push(makeSpacer());
      i += 1;
      continue;
    }

    // Bullet item: - ... or • ...
    if (line.startsWith('- ') || line.startsWith('• ')) {
      const content = line.slice(2).trim();
      const { lead, detail } = splitLeadDetail(content);
      elements.push(makeBullet(lead, detail));
      i += 1;
      continue;
    }

    // Numbered step: 1. Title：Detail
    const stepMatch = line.match(/^(\d+)\.\s+(.*)$/);
    if (stepMatch) {
      const num = stepMatch[1];
      const content = stepMatch[2].trim();
      const { lead, detail } = splitLeadDetail(content);
      const cleanTitle = lead.replace(/：$/, '');
      elements.push(makeStep(`步驟 ${num}`, cleanTitle, detail || content));
      i += 1;
      continue;
    }

    // Standard paragraph
    elements.push(makeParagraph(line));
    i += 1;
  }

  return elements;
}

export function buildUserManualDocument(
  manual: UserManualContent = DEFAULT_USER_MANUAL_CONTENT,
  versionInfo: VersionInfoContent = DEFAULT_VERSION_INFO_CONTENT
): Document {
  const todayStr = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const children: Array<Paragraph | Table> = [
    // Title Banner
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200, after: 100 },
      children: [
        new TextRun({
          text: manual.docTitle,
          bold: true,
          size: 38,
          color: COLOR_NAVY,
          font: FONT_PRIMARY,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 240 },
      children: [
        new TextRun({
          text: manual.docSubtitle,
          bold: true,
          size: 26,
          color: COLOR_BLUE,
          font: FONT_PRIMARY,
        }),
      ],
    }),
    makeInfoTable(
      ['文件項目', '內容說明'],
      [
        ['系統名稱', manual.systemName],
        ['系統版本', `${versionInfo.currentVersion}（發佈日期：${versionInfo.releaseDate}）`],
        ...(versionInfo.author ? [['系統作者', versionInfo.author]] : []),
        ['依據規範', manual.applicableCode],
        ['適用對象', manual.targetAudience],
        ['支援平台', manual.supportedPlatforms],
        ['文件匯出日期', todayStr],
      ]
    ),
    makeSpacer(),
  ];

  if (manual.quickGuideTitle.trim() || manual.quickGuideBody.trim()) {
    children.push(makeCallout(manual.quickGuideTitle.trim(), manual.quickGuideBody.trim()));
  }

  for (const chapter of manual.chapters) {
    children.push(makeChapterHeading(chapter.title));
    children.push(...parseChapterBodyToDocxElements(chapter.body));
  }

  return new Document({
    styles: {
      default: {
        document: {
          run: {
            font: FONT_PRIMARY,
            size: 21,
            color: COLOR_TEXT,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134, // ~2.0 cm
              bottom: 1134,
              left: 1134,
              right: 1134,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${manual.docTitle} ${versionInfo.currentVersion} — ${manual.docSubtitle}`,
                    size: 17,
                    color: COLOR_MUTED,
                    font: FONT_PRIMARY,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: '第 ',
                    size: 18,
                    color: COLOR_MUTED,
                    font: FONT_PRIMARY,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 18,
                    color: COLOR_MUTED,
                    font: FONT_PRIMARY,
                  }),
                  new TextRun({
                    text: ' 頁 / 共 ',
                    size: 18,
                    color: COLOR_MUTED,
                    font: FONT_PRIMARY,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 18,
                    color: COLOR_MUTED,
                    font: FONT_PRIMARY,
                  }),
                  new TextRun({
                    text: ' 頁',
                    size: 18,
                    color: COLOR_MUTED,
                    font: FONT_PRIMARY,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
}

/** 於瀏覽器一鍵產生並下載 Word (.docx) 版 APP 安裝與使用說明書 */
export async function exportUserManualDocx(
  manual: UserManualContent = DEFAULT_USER_MANUAL_CONTENT,
  versionInfo: VersionInfoContent = DEFAULT_VERSION_INFO_CONTENT
): Promise<void> {
  const doc = buildUserManualDocument(manual, versionInfo);
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${manual.docTitle}_使用說明書_${versionInfo.currentVersion}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
