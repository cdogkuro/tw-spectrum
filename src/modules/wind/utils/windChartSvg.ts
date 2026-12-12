import {
  escapeXml,
  svgStringToHiResPng,
  type HiResImageAsset,
} from '../../../utils/hiresReportEngine';
import type { WindCalculationResult } from '../types/wind';

interface StoryWindProfileRow {
  floorLabel: string;
  z: number;
  fxTf: number;
  fyTf: number;
  vxTf: number;
  vyTf: number;
  mxTfM: number;
  myTfM: number;
}

function extractStoryWindProfiles(result: WindCalculationResult): StoryWindProfileRow[] {
  let primaryLevels: Array<{ z: number; forceKgf: number }> = [];
  let orthLevels: Array<{ z: number; forceKgf: number }> = [];

  if (result.method === 'general') {
    const pLv = result.directions?.primary?.levels ?? result.levels;
    const oLv = result.directions?.orthogonal?.levels ?? [];
    primaryLevels = pLv.map((lv) => ({
      z: lv.z_action ?? lv.z_top ?? lv.z_mid,
      forceKgf: lv.W_Dz,
    }));
    orthLevels = oLv.map((lv) => ({
      z: lv.z_action ?? lv.z_top ?? lv.z_mid,
      forceKgf: lv.W_Dz,
    }));
  } else {
    const pLv = result.directions.primary.levels;
    const oLv = result.directions.orthogonal.levels;
    primaryLevels = pLv.map((lv) => ({
      z: lv.z_top,
      forceKgf: lv.S_Dz,
    }));
    orthLevels = oLv.map((lv) => ({
      z: lv.z_top,
      forceKgf: lv.S_Dz,
    }));
  }

  const n = primaryLevels.length;
  if (n === 0) return [];

  // Sort from lowest elevation to roof
  const rows: StoryWindProfileRow[] = primaryLevels.map((pl, idx) => {
    const ol = orthLevels[idx];
    const z = pl.z;
    const fxTf = pl.forceKgf / 1000;
    const fyTf = (ol ? ol.forceKgf : 0) / 1000;
    return {
      floorLabel: idx === n - 1 ? `RF (${z.toFixed(1)}m)` : `${idx + 1}F (${z.toFixed(1)}m)`,
      z,
      fxTf,
      fyTf,
      vxTf: 0,
      vyTf: 0,
      mxTfM: 0,
      myTfM: 0,
    };
  });

  // Compute cumulative shear and overturning moment from top down
  for (let i = 0; i < n; i++) {
    const baseZ = i === 0 ? 0 : rows[i - 1].z;
    let vx = 0;
    let vy = 0;
    let mx = 0;
    let my = 0;
    for (let j = i; j < n; j++) {
      vx += rows[j].fxTf;
      vy += rows[j].fyTf;
      const arm = Math.max(0, rows[j].z - baseZ);
      mx += rows[j].fxTf * arm;
      my += rows[j].fyTf * arm;
    }
    rows[i].vxTf = vx;
    rows[i].vyTf = vy;
    rows[i].mxTfM = mx;
    rows[i].myTfM = my;
  }

  return rows;
}

function buildWindForceProfileSvg(
  rows: StoryWindProfileRow[],
  result: WindCalculationResult
): string {
  const W = 860;
  const H = 430;
  const padL = 96;
  const padR = 46;
  const padT = 62;
  const padB = 54;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const hasY = rows.some((r) => Math.abs(r.fyTf) > 1e-6);
  const maxF = Math.max(
    0.1,
    ...rows.map((r) => Math.max(Math.abs(r.fxTf), Math.abs(r.fyTf)))
  );
  const niceMax = Math.ceil(maxF * 1.15 * 10) / 10;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<text x="20" y="24" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="14" font-weight="700" fill="#0F172A">各樓層順風設計風力高度分佈圖（X / Y 正交來風）</text>`,
    `<text x="20" y="42" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.5" fill="#475569">${escapeXml(
      `${result.input.location} · 地況 ${result.input.terrain} · V₁₀(C)=${result.input.v10c} m/s · h×B×L = ${result.input.h}×${result.input.B}×${result.input.L} m`
    )}</text>`,
  ];

  // Legend
  const lx = W - 260;
  parts.push(
    `<rect x="${lx}" y="15" width="12" height="10" rx="2" fill="#1D4ED8"/>`,
    `<text x="${lx + 17}" y="24" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.5" font-weight="600" fill="#1E293B">X 向風力 W_Dx (tf)</text>`
  );
  if (hasY) {
    parts.push(
      `<rect x="${lx + 132}" y="15" width="12" height="10" rx="2" fill="#0D9488"/>`,
      `<text x="${lx + 149}" y="24" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.5" font-weight="600" fill="#1E293B">Y 向風力 W_Dy (tf)</text>`
    );
  }

  // Plot frame & vertical gridlines
  parts.push(
    `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>`
  );
  const ticks = 5;
  for (let i = 0; i <= ticks; i++) {
    const val = (niceMax * i) / ticks;
    const gx = padL + (plotW * i) / ticks;
    parts.push(
      `<line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + plotH}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="${i === 0 ? '' : '3 3'}"/>`,
      `<text x="${gx.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="10" fill="#475569">${val.toFixed(1)}</text>`
    );
  }

  // Bars from bottom (1F) to top (RF)
  const n = rows.length;
  const bandH = plotH / Math.max(1, n);
  const barGroupH = Math.min(26, bandH * 0.72);
  const singleBarH = hasY ? barGroupH * 0.46 : barGroupH * 0.72;

  rows.forEach((row, idx) => {
    // idx 0 is bottom (1F), idx n-1 is top (RF)
    const cy = padT + plotH - (idx + 0.5) * bandH;
    const xBarW = (Math.abs(row.fxTf) / niceMax) * plotW;
    const yBarW = (Math.abs(row.fyTf) / niceMax) * plotW;

    // Horizontal subtle guide
    parts.push(
      `<line x1="${padL}" y1="${cy.toFixed(1)}" x2="${padL + plotW}" y2="${cy.toFixed(1)}" stroke="#EEF2F6" stroke-width="0.8"/>`,
      `<text x="${padL - 8}" y="${(cy + 3.5).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, Noto Sans TC, sans-serif" font-size="${n > 14 ? 8.5 : 10}" font-weight="600" fill="#1E293B">${escapeXml(row.floorLabel)}</text>`
    );

    if (hasY) {
      const y1 = cy - singleBarH - 1;
      const y2 = cy + 1;
      parts.push(
        `<rect x="${padL}" y="${y1.toFixed(1)}" width="${Math.max(1, xBarW).toFixed(1)}" height="${singleBarH.toFixed(1)}" rx="2" fill="#2563EB"/>`,
        `<rect x="${padL}" y="${y2.toFixed(1)}" width="${Math.max(1, yBarW).toFixed(1)}" height="${singleBarH.toFixed(1)}" rx="2" fill="#0D9488"/>`
      );
      if (n <= 18) {
        parts.push(
          `<text x="${(padL + xBarW + 5).toFixed(1)}" y="${(y1 + singleBarH * 0.78).toFixed(1)}" font-family="JetBrains Mono, Consolas, monospace" font-size="${n > 12 ? 8 : 9}" font-weight="600" fill="#1D4ED8">${row.fxTf.toFixed(2)}</text>`,
          `<text x="${(padL + yBarW + 5).toFixed(1)}" y="${(y2 + singleBarH * 0.78).toFixed(1)}" font-family="JetBrains Mono, Consolas, monospace" font-size="${n > 12 ? 8 : 9}" font-weight="600" fill="#0F766E">${row.fyTf.toFixed(2)}</text>`
        );
      }
    } else {
      const y1 = cy - singleBarH / 2;
      parts.push(
        `<rect x="${padL}" y="${y1.toFixed(1)}" width="${Math.max(1, xBarW).toFixed(1)}" height="${singleBarH.toFixed(1)}" rx="2" fill="#2563EB"/>`,
        `<text x="${(padL + xBarW + 6).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" font-weight="600" fill="#1D4ED8">${row.fxTf.toFixed(2)} tf</text>`
      );
    }
  });

  // Axis title
  parts.push(
    `<text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.5" font-weight="600" fill="#334155">各樓層順風設計風力 W_Dz (tf)</text>`,
    `</svg>`
  );
  return parts.join('');
}

function buildWindShearMomentSvg(
  rows: StoryWindProfileRow[],
  result: WindCalculationResult
): string {
  const W = 860;
  const H = 420;
  const padT = 62;
  const padB = 52;
  const plotH = H - padT - padB;
  const maxZ = Math.max(1, rows[rows.length - 1]?.z ?? result.input.h);
  const hasY = rows.some((r) => Math.abs(r.vyTf) > 1e-6);

  const panels = [
    {
      x0: 76,
      w: 344,
      title: '樓層累積剪力 V(z) (tf)',
      valX: (r: StoryWindProfileRow) => r.vxTf,
      valY: (r: StoryWindProfileRow) => r.vyTf,
      unit: 'tf',
      colorX: '#1D4ED8',
      colorY: '#0D9488',
    },
    {
      x0: 486,
      w: 344,
      title: '樓層傾倒力矩 M(z) (tf-m)',
      valX: (r: StoryWindProfileRow) => r.mxTfM,
      valY: (r: StoryWindProfileRow) => r.myTfM,
      unit: 'tf-m',
      colorX: '#B91C1C',
      colorY: '#D97706',
    },
  ];

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<text x="20" y="24" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="14" font-weight="700" fill="#0F172A">順風樓層剪力與傾倒力矩包絡分佈圖</text>`,
    `<text x="20" y="42" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.5" fill="#475569">實線：X 向來風（主向）${hasY ? '　｜　虛線：Y 向來風（正交向）' : ''}</text>`,
  ];

  for (const p of panels) {
    const maxVal = Math.max(
      0.1,
      ...rows.map((r) => Math.max(Math.abs(p.valX(r)), Math.abs(p.valY(r))))
    );
    const niceMax = Math.ceil(maxVal * 1.15 * 10) / 10;

    const toPxX = (v: number) => p.x0 + (Math.abs(v) / niceMax) * p.w;
    const toPxY = (z: number) => padT + plotH - (z / maxZ) * plotH;

    parts.push(
      `<rect x="${p.x0}" y="${padT}" width="${p.w}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>`,
      `<text x="${(p.x0 + p.w / 2).toFixed(1)}" y="${padT - 8}" text-anchor="middle" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="11.5" font-weight="700" fill="#1E3A8A">${escapeXml(p.title)}</text>`
    );

    // X ticks
    for (let i = 0; i <= 4; i++) {
      const v = (niceMax * i) / 4;
      const gx = p.x0 + (p.w * i) / 4;
      parts.push(
        `<line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + plotH}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="${i === 0 ? '' : '3 3'}"/>`,
        `<text x="${gx.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" fill="#475569">${v >= 100 ? v.toFixed(0) : v.toFixed(1)}</text>`
      );
    }

    // Y elevation ticks
    for (let i = 0; i <= 4; i++) {
      const z = (maxZ * i) / 4;
      const gy = toPxY(z);
      parts.push(
        `<line x1="${p.x0}" y1="${gy.toFixed(1)}" x2="${p.x0 + p.w}" y2="${gy.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="${i === 0 ? '' : '3 3'}"/>`,
        `<text x="${p.x0 - 7}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" fill="#475569">${z.toFixed(1)}m</text>`
      );
    }

    // Build polyline points including base (z = 0) and roof top
    const xPts: Array<{ x: number; y: number }> = [
      { x: toPxX(p.valX(rows[0])), y: toPxY(0) },
      ...rows.map((r) => ({ x: toPxX(p.valX(r)), y: toPxY(r.z) })),
    ];
    const xPoly = xPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const xArea = `${p.x0},${toPxY(0).toFixed(1)} ${xPoly} ${p.x0},${toPxY(rows[rows.length - 1].z).toFixed(1)}`;
    parts.push(
      `<polygon points="${xArea}" fill="${p.colorX}" fill-opacity="0.10"/>`,
      `<polyline points="${xPoly}" fill="none" stroke="${p.colorX}" stroke-width="2.4" stroke-linejoin="round"/>`
    );
    xPts.forEach((pt, idx) => {
      if (idx === 0 || idx === xPts.length - 1 || rows.length <= 12) {
        parts.push(
          `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.2" fill="#FFFFFF" stroke="${p.colorX}" stroke-width="2"/>`
        );
      }
    });

    if (hasY) {
      const yPts: Array<{ x: number; y: number }> = [
        { x: toPxX(p.valY(rows[0])), y: toPxY(0) },
        ...rows.map((r) => ({ x: toPxX(p.valY(r)), y: toPxY(r.z) })),
      ];
      const yPoly = yPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
      parts.push(
        `<polyline points="${yPoly}" fill="none" stroke="${p.colorY}" stroke-width="2.2" stroke-dasharray="6 4" stroke-linejoin="round"/>`
      );
    }

    // Annotate base value clearly
    const baseValX = p.valX(rows[0]);
    const baseValY = p.valY(rows[0]);
    const badgeText = hasY
      ? `基底 X=${baseValX.toFixed(1)} / Y=${baseValY.toFixed(1)} ${p.unit}`
      : `基底 X=${baseValX.toFixed(1)} ${p.unit}`;
    parts.push(
      `<rect x="${p.x0 + p.w - 196}" y="${padT + 8}" width="188" height="22" rx="4" fill="#FFFFFF" fill-opacity="0.94" stroke="#CBD5E1"/>`,
      `<text x="${p.x0 + p.w - 102}" y="${padT + 22}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans TC, sans-serif" font-size="9.5" font-weight="700" fill="#0F172A">${escapeXml(badgeText)}</text>`
    );
  }

  parts.push(`</svg>`);
  return parts.join('');
}

/**
 * Builds crisp 300-DPI PNG chart assets for Module 02 Wind Word & PDF reports.
 */
export async function buildWindReportCharts(
  result: WindCalculationResult
): Promise<HiResImageAsset[]> {
  const rows = extractStoryWindProfiles(result);
  if (rows.length === 0) return [];

  const charts: HiResImageAsset[] = [];

  const forceSvg = buildWindForceProfileSvg(rows, result);
  const forcePng = await svgStringToHiResPng(forceSvg, {
    title: '圖 1：各樓層順風設計風力高度分佈圖（X / Y 正交向）',
    subtitle: `依據建築物耐風設計規範核算 · ${result.input.location}（地況 ${result.input.terrain}）`,
    logicalWidth: 860,
    logicalHeight: 430,
    displayWidth: 540,
    scale: 3,
  });
  if (forcePng) charts.push(forcePng);

  const shearMomentSvg = buildWindShearMomentSvg(rows, result);
  const shearMomentPng = await svgStringToHiResPng(shearMomentSvg, {
    title: '圖 2：順風樓層累積剪力 V(z) 與傾倒力矩 M(z) 包絡圖',
    subtitle: '含 X 向主風向與 Y 向正交風向樓層包絡曲線',
    logicalWidth: 860,
    logicalHeight: 420,
    displayWidth: 540,
    scale: 3,
  });
  if (shearMomentPng) charts.push(shearMomentPng);

  return charts;
}
