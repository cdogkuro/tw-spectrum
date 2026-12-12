import {
  escapeXml,
  svgStringToHiResPng,
  type HiResImageAsset,
} from '../../../utils/hiresReportEngine';
import {
  computeInfluenceLine,
  detectInfluencePaths,
  getAvailableInfluenceTargets,
  getDefaultInfluenceTarget,
  type InfluenceLineResult,
  type InfluenceTarget,
} from '../engine/influenceLineSolver';
import { fmtNum } from '../engine/matrixMath';
import type { FrameAnalysisResult } from '../types/frame';

export interface FrameInfluenceExportItem {
  il: InfluenceLineResult;
  image: HiResImageAsset;
}

export interface FrameInfluenceExportSelection {
  pathId?: string;
  target?: InfluenceTarget;
  /** 'current_only' exports only the currently inspected target; 'key_set' exports current + up to 2 key complementary targets */
  mode?: 'current_only' | 'key_set';
}

/**
 * Generates a print-grade, light-theme, high-resolution SVG diagram for an Influence Line,
 * including a top structural deck schematic, positive/negative shaded areas, discontinuity jumps,
 * exact peak callouts, and an engineering metrics footer.
 */
export function buildInfluenceLineSvgString(
  il: InfluenceLineResult,
  frameResult: FrameAnalysisResult
): string {
  const W = 860;
  const H = 450;
  const padL = 72;
  const padR = 34;
  const deckTop = 58;
  const deckH = 44;
  const plotTop = 122;
  const plotBottom = 368;
  const plotW = W - padL - padR;
  const plotH = plotBottom - plotTop;

  const xMin = il.path.xMin;
  const xMax = il.path.xMax;
  const xSpan = Math.max(1e-6, xMax - xMin);

  const etas = il.points.map((p) => p.eta);
  const rawMinY = Math.min(0, ...etas);
  const rawMaxY = Math.max(0, ...etas);
  const rawSpanY = Math.max(1e-4, rawMaxY - rawMinY);
  const padYVal = rawSpanY * 0.16;
  const yMin = rawMinY < -1e-6 ? rawMinY - padYVal : -rawSpanY * 0.08;
  const yMax = rawMaxY > 1e-6 ? rawMaxY + padYVal : rawSpanY * 0.16;
  const ySpan = Math.max(1e-4, yMax - yMin);

  const toX = (x: number) => padL + ((x - xMin) / xSpan) * plotW;
  const toY = (eta: number) => plotTop + ((yMax - eta) / ySpan) * plotH;
  const yZero = toY(0);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`,
    `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="none" stroke="#E2E8F0" stroke-width="1"/>`,
    // Header title
    `<text x="20" y="24" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="14" font-weight="700" fill="#1E3A8A">${escapeXml(`影響線圖（Influence Line）：${il.targetTitle}`)}</text>`,
    `<text x="20" y="42" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.2" fill="#475569">${escapeXml(
      `移動載重路徑：${il.path.label}（總長 ${fmtNum(il.path.totalLength, 2)} m） · ${
        il.isStaticallyDeterminate ? '靜定結構（線性分段）' : '靜不定結構（Müller-Breslau 彈性曲線）'
      } · 單位：${il.ordinateUnit}`
    )}</text>`,
  ];

  // Top legend
  parts.push(
    `<rect x="${W - 220}" y="14" width="11" height="10" rx="2" fill="#10B981" fill-opacity="0.35" stroke="#059669"/>`,
    `<text x="${W - 204}" y="23" font-family="Noto Sans TC, sans-serif" font-size="10" font-weight="600" fill="#065F46">正影響區 (+)</text>`,
    `<rect x="${W - 118}" y="14" width="11" height="10" rx="2" fill="#F43F5E" fill-opacity="0.35" stroke="#E11D48"/>`,
    `<text x="${W - 102}" y="23" font-family="Noto Sans TC, sans-serif" font-size="10" font-weight="600" fill="#9F1239">負影響區 (−)</text>`
  );

  // --- Upper Deck / Beam Schematic Strip ---
  const deckY = deckTop + 18;
  parts.push(
    `<rect x="${padL}" y="${deckTop}" width="${plotW}" height="${deckH}" rx="4" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1"/>`,
    `<line x1="${toX(xMin).toFixed(1)}" y1="${deckY}" x2="${toX(xMax).toFixed(1)}" y2="${deckY}" stroke="#1E293B" stroke-width="3.2" stroke-linecap="round"/>`
  );

  const modelNodeMap = new Map(frameResult.model.nodes.map((n) => [n.id, n]));
  for (const pn of il.path.nodes) {
    const sx = toX(pn.x);
    const mn = modelNodeMap.get(pn.nodeId);
    const isTargetNode =
      (il.target.kind === 'reaction_ry' ||
        il.target.kind === 'reaction_rx' ||
        il.target.kind === 'reaction_mz' ||
        il.target.kind === 'node_uy') &&
      il.target.targetId === pn.nodeId;

    // Support marker beneath deck
    if (mn && mn.support !== 'free') {
      if (mn.support === 'fixed') {
        parts.push(
          `<rect x="${(sx - 6).toFixed(1)}" y="${deckY + 2}" width="12" height="8" fill="#475569"/>`
        );
      } else if (mn.support === 'roller_x' || mn.support === 'roller_y') {
        parts.push(
          `<polygon points="${sx.toFixed(1)},${deckY + 2} ${(sx - 6).toFixed(1)},${deckY + 11} ${(sx + 6).toFixed(1)},${deckY + 11}" fill="none" stroke="#475569" stroke-width="1.4"/>`,
          `<circle cx="${(sx - 3.5).toFixed(1)}" cy="${deckY + 13.5}" r="2" fill="none" stroke="#475569" stroke-width="1.2"/>`,
          `<circle cx="${(sx + 3.5).toFixed(1)}" cy="${deckY + 13.5}" r="2" fill="none" stroke="#475569" stroke-width="1.2"/>`
        );
      } else {
        parts.push(
          `<polygon points="${sx.toFixed(1)},${deckY + 2} ${(sx - 6).toFixed(1)},${deckY + 12} ${(sx + 6).toFixed(1)},${deckY + 12}" fill="#E2E8F0" stroke="#475569" stroke-width="1.4"/>`
        );
      }
    }

    parts.push(
      `<circle cx="${sx.toFixed(1)}" cy="${deckY}" r="${isTargetNode ? 4.5 : 3}" fill="${isTargetNode ? '#DC2626' : '#FFFFFF'}" stroke="${isTargetNode ? '#991B1B' : '#0F172A'}" stroke-width="1.8"/>`,
      `<text x="${sx.toFixed(1)}" y="${deckTop + 12}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" font-weight="700" fill="${isTargetNode ? '#B91C1C' : '#334155'}">${escapeXml(pn.label)}</text>`
    );
  }

  // Highlight target section on deck if applicable
  if (il.sectionGlobalX !== undefined) {
    const sx0 = toX(il.sectionGlobalX);
    parts.push(
      `<line x1="${sx0.toFixed(1)}" y1="${deckTop + 3}" x2="${sx0.toFixed(1)}" y2="${deckTop + deckH - 3}" stroke="#D97706" stroke-width="2" stroke-dasharray="3 2"/>`,
      `<circle cx="${sx0.toFixed(1)}" cy="${deckY}" r="4.5" fill="#F59E0B" stroke="#92400E" stroke-width="1.5"/>`
    );
  }

  // --- Main Influence Line Plot Area ---
  parts.push(
    `<rect x="${padL}" y="${plotTop}" width="${plotW}" height="${plotH}" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1"/>`
  );

  // Horizontal gridlines & Y ticks
  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const val = yMin + ((yMax - yMin) * i) / yTicks;
    const py = toY(val);
    parts.push(
      `<line x1="${padL}" y1="${py.toFixed(1)}" x2="${padL + plotW}" y2="${py.toFixed(1)}" stroke="#E2E8F0" stroke-width="0.9" stroke-dasharray="3 3"/>`,
      `<text x="${padL - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" fill="#475569">${fmtNum(val, 2)}</text>`
    );
  }

  // Vertical gridlines at path nodes + regular x ticks
  const xTickSet = new Set<number>();
  for (const pn of il.path.nodes) xTickSet.add(Number(pn.x.toFixed(3)));
  const xStepCount = Math.min(8, Math.max(4, Math.round(xSpan)));
  for (let i = 0; i <= xStepCount; i++) {
    const xv = xMin + (xSpan * i) / xStepCount;
    const tooClose = Array.from(xTickSet).some((t) => Math.abs(t - xv) < xSpan * 0.06);
    if (!tooClose) xTickSet.add(Number(xv.toFixed(3)));
  }
  const sortedXTicks = Array.from(xTickSet).sort((a, b) => a - b);
  for (const xv of sortedXTicks) {
    const px = toX(xv);
    const isNode = il.path.nodes.some((n) => Math.abs(n.x - xv) < 1e-2);
    parts.push(
      `<line x1="${px.toFixed(1)}" y1="${plotTop}" x2="${px.toFixed(1)}" y2="${plotBottom}" stroke="${isNode ? '#CBD5E1' : '#F1F5F9'}" stroke-width="${isNode ? 1 : 0.8}" stroke-dasharray="${isNode ? '4 3' : ''}"/>`,
      `<text x="${px.toFixed(1)}" y="${plotBottom + 15}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" font-weight="${isNode ? '700' : '400'}" fill="${isNode ? '#1E293B' : '#64748B'}">${fmtNum(xv, 2)}</text>`
    );
  }

  // Zero baseline
  parts.push(
    `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${padL + plotW}" y2="${yZero.toFixed(1)}" stroke="#334155" stroke-width="1.5"/>`
  );

  // Target section vertical guide
  if (il.sectionGlobalX !== undefined) {
    const sx0 = toX(il.sectionGlobalX);
    parts.push(
      `<line x1="${sx0.toFixed(1)}" y1="${plotTop}" x2="${sx0.toFixed(1)}" y2="${plotBottom}" stroke="#D97706" stroke-width="1.4" stroke-dasharray="5 3"/>`,
      `<text x="${Math.min(padL + plotW - 40, sx0 + 4).toFixed(1)}" y="${plotTop + 13}" font-family="JetBrains Mono, Noto Sans TC, sans-serif" font-size="9.2" font-weight="700" fill="#B45309">x₀=${fmtNum(il.sectionGlobalX, 2)}m</text>`
    );
  }

  // Split curve cleanly into continuous sub-segments around shear jumps
  const segments: Array<typeof il.points> = [];
  let currentSeg: typeof il.points = [];
  for (let i = 0; i < il.points.length; i++) {
    const pt = il.points[i];
    const prev = i > 0 ? il.points[i - 1] : null;
    const isJump =
      prev !== null &&
      Math.abs(pt.x - prev.x) < 1e-4 &&
      Math.abs(pt.eta - prev.eta) > 1e-4;
    if (isJump) {
      if (currentSeg.length > 0) segments.push(currentSeg);
      // Draw crisp vertical jump connector
      parts.push(
        `<line x1="${toX(pt.x).toFixed(1)}" y1="${toY(prev.eta).toFixed(1)}" x2="${toX(pt.x).toFixed(1)}" y2="${toY(pt.eta).toFixed(1)}" stroke="#1D4ED8" stroke-width="2" stroke-dasharray="3 2"/>`
      );
      currentSeg = [pt];
    } else {
      currentSeg.push(pt);
    }
  }
  if (currentSeg.length > 0) segments.push(currentSeg);

  // Draw positive and negative shaded polygons + main curve stroke
  for (const seg of segments) {
    if (seg.length < 2) continue;

    // Positive polygon
    const posPts = seg.map((p) => `${toX(p.x).toFixed(1)},${toY(Math.max(0, p.eta)).toFixed(1)}`);
    const posPoly = `${toX(seg[0].x).toFixed(1)},${yZero.toFixed(1)} ${posPts.join(' ')} ${toX(seg[seg.length - 1].x).toFixed(1)},${yZero.toFixed(1)}`;
    parts.push(`<polygon points="${posPoly}" fill="#10B981" fill-opacity="0.22"/>`);

    // Negative polygon
    const negPts = seg.map((p) => `${toX(p.x).toFixed(1)},${toY(Math.min(0, p.eta)).toFixed(1)}`);
    const negPoly = `${toX(seg[0].x).toFixed(1)},${yZero.toFixed(1)} ${negPts.join(' ')} ${toX(seg[seg.length - 1].x).toFixed(1)},${yZero.toFixed(1)}`;
    parts.push(`<polygon points="${negPoly}" fill="#F43F5E" fill-opacity="0.22"/>`);

    // Curve stroke
    const linePts = seg.map((p) => `${toX(p.x).toFixed(1)},${toY(p.eta).toFixed(1)}`).join(' ');
    parts.push(
      `<polyline points="${linePts}" fill="none" stroke="#1D4ED8" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`
    );
  }

  // Zero-crossing markers
  for (const zx of il.zeroCrossings) {
    if (zx <= xMin + 1e-3 || zx >= xMax - 1e-3) continue;
    const px = toX(zx);
    parts.push(
      `<circle cx="${px.toFixed(1)}" cy="${yZero.toFixed(1)}" r="3.4" fill="#FFFFFF" stroke="#475569" stroke-width="1.6"/>`
    );
  }

  // Peak annotations (max positive & max negative)
  const drawPeakBadge = (
    xVal: number,
    etaVal: number,
    labelPrefix: string,
    color: string,
    bgColor: string,
    borderColor: string,
    preferAbove: boolean
  ) => {
    if (Math.abs(etaVal) < 1e-5) return;
    const px = toX(xVal);
    const py = toY(etaVal);
    const text = `${labelPrefix} = ${etaVal >= 0 ? '+' : ''}${fmtNum(etaVal, 4)} @ x=${fmtNum(xVal, 3)}m`;
    const boxW = Math.min(230, Math.max(130, text.length * 6.3 + 14));
    const boxH = 20;
    const bx = Math.max(padL + 4, Math.min(padL + plotW - boxW - 4, px - boxW / 2));
    const by = preferAbove
      ? Math.max(plotTop + 4, py - boxH - 10)
      : Math.min(plotBottom - boxH - 4, py + 10);

    parts.push(
      `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${(bx + boxW / 2).toFixed(1)}" y2="${(preferAbove ? by + boxH : by).toFixed(1)}" stroke="${color}" stroke-width="1.1" stroke-dasharray="2 2"/>`,
      `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.8" fill="${color}" stroke="#FFFFFF" stroke-width="1.8"/>`,
      `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH}" rx="4" fill="${bgColor}" stroke="${borderColor}" stroke-width="1.1"/>`,
      `<text x="${(bx + boxW / 2).toFixed(1)}" y="${(by + 13.5).toFixed(1)}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="9.5" font-weight="700" fill="${color}">${escapeXml(text)}</text>`
    );
  };

  drawPeakBadge(
    il.maxPositive.x,
    il.maxPositive.eta,
    'max η⁺',
    '#047857',
    '#ECFDF5',
    '#6EE7B7',
    true
  );
  drawPeakBadge(
    il.maxNegative.x,
    il.maxNegative.eta,
    'max η⁻',
    '#BE123C',
    '#FFF1F2',
    '#FDA4AF',
    false
  );

  // Axis labels
  parts.push(
    `<text x="${(padL + plotW / 2).toFixed(1)}" y="${plotBottom + 32}" text-anchor="middle" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.2" font-weight="600" fill="#334155">單位移動載重座標 x (m)</text>`,
    `<text x="18" y="${((plotTop + plotBottom) / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 18 ${((plotTop + plotBottom) / 2).toFixed(1)})" font-family="Noto Sans TC, Microsoft JhengHei, sans-serif" font-size="10.2" font-weight="600" fill="#334155">${escapeXml(`影響值 η(x) (${il.ordinateUnit})`)}</text>`
  );

  // Bottom engineering metrics bar
  const barY = 412;
  const barH = 28;
  const metrics = [
    `最大正值：+${fmtNum(il.maxPositive.eta, 4)} (x=${fmtNum(il.maxPositive.x, 3)}m)`,
    `最大負值：${fmtNum(il.maxNegative.eta, 4)} (x=${fmtNum(il.maxNegative.x, 3)}m)`,
    `正面積 A⁺：+${fmtNum(il.positiveArea, 3)} ${il.areaUnit}`,
    `負面積 A⁻：${fmtNum(il.negativeArea, 3)} ${il.areaUnit}`,
    `淨面積：${fmtNum(il.netArea, 3)} ${il.areaUnit}`,
  ];
  parts.push(
    `<rect x="16" y="${barY}" width="${W - 32}" height="${barH}" rx="5" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="0.9"/>`,
    `<text x="${W / 2}" y="${barY + 17.5}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans TC, sans-serif" font-size="9.5" font-weight="600" fill="#1E293B">${escapeXml(metrics.join('   ｜   '))}</text>`,
    `</svg>`
  );

  return parts.join('');
}

function targetKey(t: InfluenceTarget): string {
  const r = t.sectionRatio !== undefined ? Math.round(t.sectionRatio * 1000) : -1;
  return `${t.kind}:${t.targetId}:${r}`;
}

/**
 * Computes and rasterizes high-resolution 300-DPI Influence Line charts for Word & PDF calculation books.
 */
export async function buildInfluenceLineExportBundle(
  frameResult: FrameAnalysisResult,
  selection?: FrameInfluenceExportSelection
): Promise<FrameInfluenceExportItem[]> {
  const paths = detectInfluencePaths(frameResult);
  if (paths.length === 0) return [];

  const activePath =
    (selection?.pathId ? paths.find((p) => p.id === selection.pathId) : undefined) ?? paths[0];
  const allTargets = getAvailableInfluenceTargets(frameResult);
  if (allTargets.length === 0) return [];

  const chosenTargets: InfluenceTarget[] = [];
  const seen = new Set<string>();
  const pushTarget = (t: InfluenceTarget) => {
    const k = targetKey(t);
    if (!seen.has(k)) {
      seen.add(k);
      chosenTargets.push(t);
    }
  };

  if (selection?.target) {
    pushTarget(selection.target);
  } else {
    pushTarget(getDefaultInfluenceTarget(frameResult));
  }

  const mode = selection?.mode ?? 'key_set';
  if (mode === 'key_set') {
    const pathMemberIds = new Set(activePath.spans.map((s) => s.memberId));
    // Add primary support reaction if not already included
    const firstRy = allTargets.find((o) => o.kind === 'reaction_ry');
    if (firstRy && chosenTargets.length < 3) {
      pushTarget({ kind: firstRy.kind, targetId: firstRy.targetId });
    }
    if (frameResult.truss.applicable) {
      // Add key truss axial member
      for (const opt of allTargets) {
        if (chosenTargets.length >= 3) break;
        if (opt.kind === 'member_axial') {
          pushTarget({ kind: opt.kind, targetId: opt.targetId });
        }
      }
    } else {
      // Add key span mid-section moment & shear on the active moving load path
      const pathMoment =
        allTargets.find((o) => o.kind === 'member_moment' && pathMemberIds.has(o.targetId)) ??
        allTargets.find((o) => o.kind === 'member_moment');
      if (pathMoment && chosenTargets.length < 3) {
        pushTarget({ kind: pathMoment.kind, targetId: pathMoment.targetId, sectionRatio: 0.5 });
      }
      const pathShear =
        allTargets.find((o) => o.kind === 'member_shear' && pathMemberIds.has(o.targetId)) ??
        allTargets.find((o) => o.kind === 'member_shear');
      if (pathShear && chosenTargets.length < 3) {
        pushTarget({ kind: pathShear.kind, targetId: pathShear.targetId, sectionRatio: 0.5 });
      }
    }
  }

  const items: FrameInfluenceExportItem[] = [];
  for (const target of chosenTargets) {
    try {
      const il = computeInfluenceLine(frameResult, activePath, target);
      const svg = buildInfluenceLineSvgString(il, frameResult);
      const image = await svgStringToHiResPng(svg, {
        title: `影響線圖：${il.targetTitle}`,
        subtitle: `移動載重路徑：${il.path.label}（${il.isStaticallyDeterminate ? '靜定' : '靜不定'} · 300-DPI）`,
        logicalWidth: 860,
        logicalHeight: 450,
        displayWidth: 540,
        scale: 3,
      });
      if (image) {
        items.push({ il, image });
      }
    } catch {
      // Skip unsupported target gracefully
    }
  }

  return items;
}
