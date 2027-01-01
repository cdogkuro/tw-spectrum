import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Search,
  Table2,
  AlertTriangle,
  Layers,
} from 'lucide-react';
import {
  CaseResults,
  FrameDef,
  getMidasRebarForFrame,
  hasMidasRebarData,
  MidasBarLayer,
  MidasBeamRebarDesign,
  MidasBeamSectionRebar,
  MidasColumnRebarDesign,
  MidasRebarSortMode,
  MidasStirrupInfo,
  StructuralModel,
} from '../types/structural';
import {
  BeamRebarDesignResult,
  buildRebarDesignFromMidas,
  ColumnRebarDesignResult,
  ConcreteDesignParams,
  getActualMemberSectionCm,
  getColumnMidZoneStirrup,
} from '../utils/twConcreteCode';
import { formatStoryMemberLabel } from '../utils/storyConvention';
import { getColumnPlanScheduleOrientation } from '../utils/localAxes';
import { downloadTextFile } from '../utils/etabsBridge';

type CompareStatus = 'exact' | 'rounded' | 'diff' | 'missing';

interface BeamCompareRow {
  key: string;
  representativeFrame: FrameDef;
  memberCount: number;
  storiesLabel: string;
  sectionLabel: string;
  memberIdText: string;
  b: number;
  h: number;
  midas: MidasBeamRebarDesign | null;
  postcad: BeamRebarDesignResult | null;
  status: CompareStatus;
  diffNote: string;
}

interface ColumnCompareRow {
  key: string;
  representativeFrame: FrameDef;
  memberCount: number;
  storiesLabel: string;
  sectionLabel: string;
  memberIdText: string;
  b: number;
  h: number;
  betaAngleDeg: number;
  localAxisX: 'z' | 'y';
  localAxisY: 'y' | 'z';
  midas: MidasColumnRebarDesign | null;
  postcad: ColumnRebarDesignResult | null;
  status: CompareStatus;
  diffNote: string;
}

function formatMidasLayerGroup(layers: MidasBarLayer[]): string {
  if (!layers || layers.length === 0) return '—';
  const byLayer = new Map<number, Map<string, number>>();
  for (const item of layers) {
    if (!item.number || item.number <= 0) continue;
    const lyr = item.layer <= 1 ? 1 : 2;
    if (!byLayer.has(lyr)) byLayer.set(lyr, new Map());
    const nameMap = byLayer.get(lyr)!;
    nameMap.set(item.rebarName, (nameMap.get(item.rebarName) || 0) + item.number);
  }
  const formatOneLayer = (m: Map<string, number>) =>
    Array.from(m.entries())
      .map(([name, cnt]) => `${cnt}-${name}`)
      .join('+');

  const parts: string[] = [];
  if (byLayer.has(1)) parts.push(formatOneLayer(byLayer.get(1)!));
  if (byLayer.has(2)) parts.push(formatOneLayer(byLayer.get(2)!));
  return parts.length > 0 ? parts.join(' / ') : '—';
}

function sumLayerCount(layers: MidasBarLayer[]): number {
  return layers.reduce((acc, x) => acc + (x.number > 0 ? x.number : 0), 0);
}

function formatMidasStirrup(st?: MidasStirrupInfo): string {
  if (!st || !st.spacingCm) return '—';
  const sp = Number(st.spacingCm.toFixed(1));
  return `${st.number || 2}-${st.rebarName}@${sp}`;
}

function formatBeamZoneText(
  count: number,
  barName: string,
  layers?: [number, number],
  bar2Name?: string
): string {
  if (layers && layers[1] > 0) {
    const second = bar2Name || barName;
    return `${layers[0]}-${barName} / ${layers[1]}-${second}`;
  }
  return `${count}-${barName}`;
}

function formatStoryRange(stories: string[], storyOrderMap: Map<string, number>): string {
  const uniq = Array.from(new Set(stories.filter(Boolean)));
  if (uniq.length === 0) return '—';
  if (uniq.length === 1) return uniq[0];
  uniq.sort((a, b) => (storyOrderMap.get(a) ?? 999) - (storyOrderMap.get(b) ?? 999));
  if (uniq.length <= 3) return uniq.join(', ');
  return `${uniq[uniq.length - 1]}~${uniq[0]} (${uniq.length}層)`;
}

function evaluateBeamCompareStatus(
  midas: MidasBeamRebarDesign | null,
  postcad: BeamRebarDesignResult | null
): { status: CompareStatus; note: string } {
  if (!midas || !postcad) return { status: 'missing', note: '無 MGN 配筋資料' };

  const mTopI = sumLayerCount([...midas.iSection.topCornerBars, ...midas.iSection.topMiddleBars]);
  const mBotI = sumLayerCount(midas.iSection.bottomBars);
  const mTopM = sumLayerCount([...midas.mSection.topCornerBars, ...midas.mSection.topMiddleBars]);
  const mBotM = sumLayerCount(midas.mSection.bottomBars);
  const mTopJ = sumLayerCount([...midas.jSection.topCornerBars, ...midas.jSection.topMiddleBars]);
  const mBotJ = sumLayerCount(midas.jSection.bottomBars);

  const mainMatches =
    (mTopI === 0 || Math.max(2, mTopI) === postcad.zones.left.topCount) &&
    (mBotI === 0 || Math.max(2, mBotI) === postcad.zones.left.botCount) &&
    (mTopM === 0 || Math.max(2, mTopM) === postcad.zones.mid.topCount) &&
    (mBotM === 0 || Math.max(2, mBotM) === postcad.zones.mid.botCount) &&
    (mTopJ === 0 || Math.max(2, mTopJ) === postcad.zones.right.topCount) &&
    (mBotJ === 0 || Math.max(2, mBotJ) === postcad.zones.right.botCount);

  if (!mainMatches) {
    return { status: 'diff', note: '主筋支數與 MGN 有差異' };
  }

  const rawEndL = midas.iSection.mainStirrup?.spacingCm;
  const rawEndR = midas.jSection.mainStirrup?.spacingCm;
  const rawMid = midas.mSection.mainStirrup?.spacingCm;
  const outEndL = postcad.stirrupSpacingLeftCm ?? postcad.stirrupSpacingEndCm;
  const outEndR = postcad.stirrupSpacingRightCm ?? postcad.stirrupSpacingEndCm;
  const outMid = postcad.stirrupSpacingMidCm;

  const spacingRounded =
    (rawEndL !== undefined && Math.abs(rawEndL - outEndL) > 0.15) ||
    (rawEndR !== undefined && Math.abs(rawEndR - outEndR) > 0.15) ||
    (rawMid !== undefined && Math.abs(rawMid - outMid) > 0.15);

  if (spacingRounded) {
    return { status: 'rounded', note: '箍筋間距依施工級距向下歸整' };
  }
  return { status: 'exact', note: '主筋與箍筋與 MGN 完全一致' };
}

function evaluateColumnCompareStatus(
  midas: MidasColumnRebarDesign | null,
  postcad: ColumnRebarDesignResult | null
): { status: CompareStatus; note: string } {
  if (!midas || !postcad) return { status: 'missing', note: '無 MGN 配筋資料' };

  const midasTotal =
    (midas.cornerBar?.number || 0) +
    (midas.midMajorAxisBar?.number || 0) +
    (midas.midMinorAxisBar?.number || 0);

  if (midasTotal > 0 && midasTotal !== postcad.totalBars) {
    return {
      status: 'diff',
      note: `主筋總數 MGN=${midasTotal} vs 輸出=${postcad.totalBars}`,
    };
  }

  const rawEndSp = midas.majorStirrup?.spacingCm ?? midas.minorStirrup?.spacingCm;
  const rawMidSp =
    midas.majorStirrupMid?.spacingCm ?? midas.minorStirrupMid?.spacingCm ?? rawEndSp;
  const midSt = getColumnMidZoneStirrup(postcad);

  const spacingRounded =
    (rawEndSp !== undefined && Math.abs(rawEndSp - postcad.stirrupSpacingEndCm) > 0.15) ||
    (rawMidSp !== undefined && Math.abs(rawMidSp - midSt.spacingCm) > 0.15);

  if (spacingRounded) {
    return { status: 'rounded', note: '箍筋間距依施工級距向下歸整' };
  }
  return { status: 'exact', note: '主筋與箍筋與 MGN 完全一致' };
}

function csvEscape(value: string | number | undefined | null): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const MgnRebarCompareView: React.FC<{
  model: StructuralModel;
  activeResults: CaseResults | null | undefined;
  params: ConcreteDesignParams;
  midasRebarSortMode: MidasRebarSortMode;
  hasMidasPropertyRebar: boolean;
  hasMidasMemberRebar: boolean;
  onChangeMidasRebarSortMode?: (mode: MidasRebarSortMode) => void;
  onInspectFrame: (frame: FrameDef) => void;
}> = ({
  model,
  activeResults,
  params,
  midasRebarSortMode,
  hasMidasPropertyRebar,
  hasMidasMemberRebar,
  onChangeMidasRebarSortMode,
  onInspectFrame,
}) => {
  const [activeKind, setActiveKind] = useState<'beam' | 'column'>('beam');
  const [groupBySection, setGroupBySection] = useState<boolean>(
    midasRebarSortMode === 'property'
  );
  const [storyFilter, setStoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CompareStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const hasMidas = hasMidasRebarData(model);

  const storiesTopDown = useMemo(() => {
    return [...model.stories].sort((a, b) => b.elevation - a.elevation).map((s) => s.name);
  }, [model.stories]);

  const storyOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    storiesTopDown.forEach((s, i) => map.set(s, i));
    return map;
  }, [storiesTopDown]);

  const { beamRows, columnRows } = useMemo(() => {
    const beamFrames = model.frames.filter((f) => f.type === 'beam');
    const colFrames = model.frames.filter((f) => f.type === 'column');

    const sortFrames = (list: FrameDef[]) =>
      [...list].sort((a, b) => {
        const sA = storyOrderMap.get(a.story) ?? 999;
        const sB = storyOrderMap.get(b.story) ?? 999;
        if (sA !== sB) return sA - sB;
        const secCmp = a.section.localeCompare(b.section, undefined, { numeric: true });
        if (secCmp !== 0) return secCmp;
        return a.label.localeCompare(b.label, undefined, { numeric: true });
      });

    const buildBeamRowFromFrames = (
      key: string,
      frames: FrameDef[],
      grouped: boolean
    ): BeamCompareRow => {
      const rep = frames[0];
      const raw = getMidasRebarForFrame(model, rep.id, midasRebarSortMode);
      const midas = raw && raw.kind === 'beam' ? raw : null;
      const force = activeResults?.frameForces[rep.id] || null;
      const built = midas ? buildRebarDesignFromMidas(rep, midas, force, params) : null;
      const postcad = built && built.kind === 'beam' ? built : null;
      const sec = getActualMemberSectionCm(rep);
      const { status, note } = evaluateBeamCompareStatus(midas, postcad);
      return {
        key,
        representativeFrame: rep,
        memberCount: frames.length,
        storiesLabel: grouped
          ? formatStoryRange(
              frames.map((f) => f.story),
              storyOrderMap
            )
          : rep.story,
        sectionLabel: rep.section,
        memberIdText: grouped
          ? `${frames.length} 支`
          : midas?.memberId
            ? `#${midas.memberId}`
            : rep.memberId
              ? `#${rep.memberId}`
              : rep.id,
        b: postcad?.b ?? sec.b,
        h: postcad?.h ?? sec.h,
        midas,
        postcad,
        status,
        diffNote: note,
      };
    };

    const buildColumnRowFromFrames = (
      key: string,
      frames: FrameDef[],
      grouped: boolean
    ): ColumnCompareRow => {
      const rep = frames[0];
      const raw = getMidasRebarForFrame(model, rep.id, midasRebarSortMode);
      const midas = raw && raw.kind === 'column' ? raw : null;
      const force = activeResults?.frameForces[rep.id] || null;
      const built = midas ? buildRebarDesignFromMidas(rep, midas, force, params) : null;
      const postcad = built && built.kind === 'column' ? built : null;
      const sec = getActualMemberSectionCm(rep);
      const colOrient = getColumnPlanScheduleOrientation(rep);
      const fallbackB = colOrient.isHAlongGlobalX ? sec.h : sec.b;
      const fallbackH = colOrient.isHAlongGlobalX ? sec.b : sec.h;
      const { status, note } = evaluateColumnCompareStatus(midas, postcad);
      return {
        key,
        representativeFrame: rep,
        memberCount: frames.length,
        storiesLabel: grouped
          ? formatStoryRange(
              frames.map((f) => f.story),
              storyOrderMap
            )
          : rep.story,
        sectionLabel: rep.section,
        memberIdText: grouped
          ? `${frames.length} 支`
          : midas?.memberId
            ? `#${midas.memberId}`
            : rep.memberId
              ? `#${rep.memberId}`
              : rep.id,
        b: postcad?.b ?? fallbackB,
        h: postcad?.h ?? fallbackH,
        betaAngleDeg: colOrient.betaAngleDeg,
        localAxisX: postcad?.localAxisX ?? colOrient.localAxisX,
        localAxisY: postcad?.localAxisY ?? colOrient.localAxisY,
        midas,
        postcad,
        status,
        diffNote: note,
      };
    };

    const filteredBeamsByStory =
      storyFilter === 'ALL'
        ? beamFrames
        : beamFrames.filter((f) => f.story === storyFilter);
    const filteredColsByStory =
      storyFilter === 'ALL'
        ? colFrames
        : colFrames.filter((f) => f.story === storyFilter);

    let bRows: BeamCompareRow[];
    let cRows: ColumnCompareRow[];

    if (groupBySection) {
      const bMap = new Map<string, FrameDef[]>();
      for (const fr of sortFrames(filteredBeamsByStory)) {
        const raw = getMidasRebarForFrame(model, fr.id, midasRebarSortMode);
        const key = `${fr.section}__${raw?.summaryText || 'none'}`;
        if (!bMap.has(key)) bMap.set(key, []);
        bMap.get(key)!.push(fr);
      }
      bRows = Array.from(bMap.entries())
        .map(([k, list]) => buildBeamRowFromFrames(k, list, true))
        .sort((a, b) =>
          a.sectionLabel.localeCompare(b.sectionLabel, undefined, { numeric: true })
        );

      const cMap = new Map<string, FrameDef[]>();
      for (const fr of sortFrames(filteredColsByStory)) {
        const raw = getMidasRebarForFrame(model, fr.id, midasRebarSortMode);
        const orient = getColumnPlanScheduleOrientation(fr);
        const beta180 = ((Math.round(orient.betaAngleDeg) % 180) + 180) % 180;
        const key = `${fr.section}__${orient.localAxisX}_beta${beta180}__${raw?.summaryText || 'none'}`;
        if (!cMap.has(key)) cMap.set(key, []);
        cMap.get(key)!.push(fr);
      }
      cRows = Array.from(cMap.entries())
        .map(([k, list]) => buildColumnRowFromFrames(k, list, true))
        .sort((a, b) => {
          const nameCmp = a.sectionLabel.localeCompare(b.sectionLabel, undefined, { numeric: true });
          if (nameCmp !== 0) return nameCmp;
          return a.betaAngleDeg - b.betaAngleDeg;
        });
    } else {
      bRows = sortFrames(filteredBeamsByStory).map((fr) =>
        buildBeamRowFromFrames(fr.id, [fr], false)
      );
      cRows = sortFrames(filteredColsByStory).map((fr) =>
        buildColumnRowFromFrames(fr.id, [fr], false)
      );
    }

    return { beamRows: bRows, columnRows: cRows };
  }, [model, activeResults, params, midasRebarSortMode, groupBySection, storyFilter, storyOrderMap]);

  const query = searchQuery.trim().toLowerCase();

  const visibleBeamRows = useMemo(() => {
    return beamRows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!query) return true;
      const haystack = [
        row.sectionLabel,
        row.storiesLabel,
        row.representativeFrame.label,
        row.memberIdText,
        `${row.b}x${row.h}`,
        row.midas?.summaryText || '',
        row.postcad?.rebarSummaryText || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [beamRows, statusFilter, query]);

  const visibleColumnRows = useMemo(() => {
    return columnRows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!query) return true;
      const haystack = [
        row.sectionLabel,
        row.storiesLabel,
        row.representativeFrame.label,
        row.memberIdText,
        `${row.b}x${row.h}`,
        row.midas?.summaryText || '',
        row.postcad?.rebarSummaryText || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [columnRows, statusFilter, query]);

  const activeRowsCount = activeKind === 'beam' ? visibleBeamRows.length : visibleColumnRows.length;
  const stats = useMemo(() => {
    const list = activeKind === 'beam' ? beamRows : columnRows;
    let exact = 0;
    let rounded = 0;
    let diff = 0;
    let missing = 0;
    for (const r of list) {
      if (r.status === 'exact') exact++;
      else if (r.status === 'rounded') rounded++;
      else if (r.status === 'diff') diff++;
      else missing++;
    }
    return { total: list.length, exact, rounded, diff, missing };
  }, [activeKind, beamRows, columnRows]);

  const handleExportCsv = () => {
    const modeTag = midasRebarSortMode === 'property' ? 'Property' : 'Member';
    if (activeKind === 'beam') {
      const headers = [
        '斷面名稱',
        groupBySection ? '涵蓋樓層' : '樓層',
        groupBySection ? '構件支數' : '構件編號',
        'MGN_MemberID',
        '寬b(cm)',
        '深h(cm)',
        '保護層Top/Bot/Side(cm)',
        'MGN_I端上筋',
        'MGN_I端下筋',
        'MGN_I端箍筋',
        'MGN_I端As_req上/下(cm2)',
        'MGN_M端上筋',
        'MGN_M端下筋',
        'MGN_M端箍筋',
        'MGN_M端As_req上/下(cm2)',
        'MGN_J端上筋',
        'MGN_J端下筋',
        'MGN_J端箍筋',
        'MGN_J端As_req上/下(cm2)',
        'MGN_腹筋',
        '本系統輸出配筋(PostCAD)',
        '比對狀態',
        '備註',
      ];

      const fmtReq = (sec?: MidasBeamSectionRebar) => {
        if (!sec) return '';
        const top = (sec.reqAsTopCornerCm2 || 0) + (sec.reqAsTopMiddleCm2 || 0);
        const bot = sec.reqAsBottomCm2 || 0;
        if (top <= 0 && bot <= 0) return '';
        return `${top.toFixed(2)} / ${bot.toFixed(2)}`;
      };

      const lines = visibleBeamRows.map((row) => {
        const m = row.midas;
        const p = row.postcad;
        const postcadText = p
          ? `L:${p.zones.left.topCount}-${p.zones.left.topBar.metricName}/${p.zones.left.botCount}-${p.zones.left.botBar.metricName} ${p.stirrupLegsLeft ?? p.stirrupLegs}-${p.stirrupBar.metricName}@${p.stirrupSpacingLeftCm ?? p.stirrupSpacingEndCm} | M:${p.zones.mid.topCount}-${p.zones.mid.topBar.metricName}/${p.zones.mid.botCount}-${p.zones.mid.botBar.metricName} ${p.stirrupLegsMid ?? p.stirrupLegs}-${p.stirrupBar.metricName}@${p.stirrupSpacingMidCm} | R:${p.zones.right.topCount}-${p.zones.right.topBar.metricName}/${p.zones.right.botCount}-${p.zones.right.botBar.metricName} ${p.stirrupLegsRight ?? p.stirrupLegs}-${p.stirrupBar.metricName}@${p.stirrupSpacingRightCm ?? p.stirrupSpacingEndCm}`
          : '';
        return [
          row.sectionLabel,
          row.storiesLabel,
          groupBySection
            ? row.memberCount
            : formatStoryMemberLabel(row.representativeFrame.story, row.representativeFrame.label),
          m?.memberId ?? '',
          row.b,
          row.h,
          m ? `${m.coverTopCm}/${m.coverBottomCm}/${m.coverSideCm}` : '',
          m ? formatMidasLayerGroup([...m.iSection.topCornerBars, ...m.iSection.topMiddleBars]) : '',
          m ? formatMidasLayerGroup(m.iSection.bottomBars) : '',
          m ? formatMidasStirrup(m.iSection.mainStirrup) : '',
          fmtReq(m?.iSection),
          m ? formatMidasLayerGroup([...m.mSection.topCornerBars, ...m.mSection.topMiddleBars]) : '',
          m ? formatMidasLayerGroup(m.mSection.bottomBars) : '',
          m ? formatMidasStirrup(m.mSection.mainStirrup) : '',
          fmtReq(m?.mSection),
          m ? formatMidasLayerGroup([...m.jSection.topCornerBars, ...m.jSection.topMiddleBars]) : '',
          m ? formatMidasLayerGroup(m.jSection.bottomBars) : '',
          m ? formatMidasStirrup(m.jSection.mainStirrup) : '',
          fmtReq(m?.jSection),
          m?.iSection.sideBar?.number
            ? `${m.iSection.sideBar.number}-${m.iSection.sideBar.rebarName}`
            : '',
          postcadText,
          row.status === 'exact'
            ? '完全一致'
            : row.status === 'rounded'
              ? '間距歸整'
              : row.status === 'diff'
                ? '差異'
                : '無MGN資料',
          row.diffNote,
        ]
          .map(csvEscape)
          .join(',');
      });

      const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...lines].join('\n');
      downloadTextFile(
        `${model.metadata.id}_MGN_Beam_Rebar_${modeTag}.csv`,
        csv,
        'text/csv;charset=utf-8'
      );
      return;
    }

    const headers = [
      '斷面名稱',
      groupBySection ? '涵蓋樓層' : '樓層',
      groupBySection ? '構件支數' : '構件編號',
      'MGN_MemberID',
      '寬X(cm)',
      '深Y(cm)',
      'Beta角(deg)',
      '保護層(cm)',
      'MGN_角筋',
      'MGN_強軸中筋',
      'MGN_弱軸中筋',
      'MGN_總主筋支數',
      'MGN_需求主筋As(cm2)',
      'MGN_端部主向箍筋',
      'MGN_端部次向箍筋',
      'MGN_中央主向箍筋',
      'MGN_中央次向箍筋',
      'MGN_圍束區長lo(cm)',
      '本系統輸出主筋',
      '本系統輸出端箍筋',
      '本系統輸出中箍筋',
      '比對狀態',
      '備註',
    ];

    const lines = visibleColumnRows.map((row) => {
      const m = row.midas;
      const p = row.postcad;
      const midSt = p ? getColumnMidZoneStirrup(p) : null;
      const midasTotal = m
        ? (m.cornerBar?.number || 0) +
          (m.midMajorAxisBar?.number || 0) +
          (m.midMinorAxisBar?.number || 0)
        : 0;
      const reqAs = m
        ? (m.reqCornerAsCm2 || 0) + (m.reqMajorAxisAsCm2 || 0) + (m.reqMinorAxisAsCm2 || 0)
        : 0;
      const loText =
        m && (m.lcrEndICm || m.lcrEndJCm)
          ? `${Math.max(m.lcrEndICm || 0, m.lcrEndJCm || 0).toFixed(0)}`
          : '';
      return [
        row.sectionLabel,
        row.storiesLabel,
        groupBySection
          ? row.memberCount
          : formatStoryMemberLabel(row.representativeFrame.story, row.representativeFrame.label),
        m?.memberId ?? '',
        row.b,
        row.h,
        row.betaAngleDeg,
        m ? m.coverCm : '',
        m?.cornerBar?.number ? `${m.cornerBar.number}-${m.cornerBar.rebarName}` : '',
        m?.midMajorAxisBar?.number
          ? `${m.midMajorAxisBar.number}-${m.midMajorAxisBar.rebarName}`
          : '',
        m?.midMinorAxisBar?.number
          ? `${m.midMinorAxisBar.number}-${m.midMinorAxisBar.rebarName}`
          : '',
        midasTotal > 0 ? `${midasTotal}-${m?.cornerBar?.rebarName || ''}` : '',
        reqAs > 0 ? reqAs.toFixed(2) : '',
        formatMidasStirrup(m?.majorStirrup),
        formatMidasStirrup(m?.minorStirrup),
        formatMidasStirrup(m?.majorStirrupMid),
        formatMidasStirrup(m?.minorStirrupMid),
        loText,
        p ? `${p.totalBars}-${p.mainBar.metricName} (${p.nx}x${p.ny})` : '',
        p ? `${p.stirrupBar.metricName}@${p.stirrupSpacingEndCm} (${p.legsX}x${p.legsY}肢)` : '',
        midSt ? `${midSt.stirrupBar.metricName}@${midSt.spacingCm} (${midSt.legsX}x${midSt.legsY}肢)` : '',
        row.status === 'exact'
          ? '完全一致'
          : row.status === 'rounded'
            ? '間距歸整'
            : row.status === 'diff'
              ? '差異'
              : '無MGN資料',
        row.diffNote,
      ]
        .map(csvEscape)
        .join(',');
    });

    const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...lines].join('\n');
    downloadTextFile(
      `${model.metadata.id}_MGN_Column_Rebar_${modeTag}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const renderStatusBadge = (status: CompareStatus, note: string) => {
    if (status === 'exact') {
      return (
        <span
          title={note}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium whitespace-nowrap"
        >
          <CheckCircle2 className="w-3 h-3" />
          完全一致
        </span>
      );
    }
    if (status === 'rounded') {
      return (
        <span
          title={note}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-medium whitespace-nowrap"
        >
          <AlertTriangle className="w-3 h-3" />
          間距歸整
        </span>
      );
    }
    if (status === 'diff') {
      return (
        <span
          title={note}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[11px] font-medium whitespace-nowrap"
        >
          <AlertTriangle className="w-3 h-3" />
          有差異
        </span>
      );
    }
    return (
      <span
        title={note}
        className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400 text-[11px] whitespace-nowrap"
      >
        無 MGN
      </span>
    );
  };

  const renderMidasBeamSecCell = (sec?: MidasBeamSectionRebar) => {
    if (!sec) return <span className="text-slate-600">—</span>;
    const topText = formatMidasLayerGroup([...sec.topCornerBars, ...sec.topMiddleBars]);
    const botText = formatMidasLayerGroup(sec.bottomBars);
    const stText = formatMidasStirrup(sec.mainStirrup);
    const reqTop = (sec.reqAsTopCornerCm2 || 0) + (sec.reqAsTopMiddleCm2 || 0);
    const reqBot = sec.reqAsBottomCm2 || 0;
    return (
      <div className="space-y-0.5 leading-tight font-mono text-[11px] tabular-nums">
        <div>
          <span className="text-slate-500 mr-1">上</span>
          <span className="text-sky-300 font-semibold">{topText}</span>
        </div>
        <div>
          <span className="text-slate-500 mr-1">下</span>
          <span className="text-emerald-300 font-semibold">{botText}</span>
        </div>
        <div>
          <span className="text-slate-500 mr-1">箍</span>
          <span className="text-amber-300">{stText}</span>
        </div>
        {(reqTop > 0 || reqBot > 0) && (
          <div className="text-[10px] text-slate-500">
            As {reqTop.toFixed(1)}/{reqBot.toFixed(1)}
          </div>
        )}
      </div>
    );
  };

  if (!hasMidas) {
    return (
      <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-10 text-center space-y-3">
        <Table2 className="w-8 h-8 text-slate-500 mx-auto" />
        <div className="text-sm font-semibold text-slate-200">
          目前模型未包含 MIDAS Gen (.mgn) DesignDB 配筋資料
        </div>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          請透過右上角「匯入模型」載入已完成 RC 配筋設計之 Midas Gen `.mgn` 檔案，即可在此逐項整理並比對梁、柱之 Sorted by Property 與 Sorted by Member 配筋表。
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-4 space-y-3">
      {/* Header & Kind / Mode Switchers */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
            <Table2 className="w-4 h-4 text-sky-400" />
            <span>MGN 原始配筋整理與 MIDAS Gen 比對表</span>
          </div>
          <div className="flex items-center gap-1 rounded-md bg-[#090d16] p-0.5 border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setActiveKind('beam')}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                activeKind === 'beam'
                  ? 'bg-sky-500/20 text-sky-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              梁配筋表 ({beamRows.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveKind('column')}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                activeKind === 'column'
                  ? 'bg-sky-500/20 text-sky-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              柱配筋表 ({columnRows.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Property vs Member Table Switcher */}
          <div className="flex items-center gap-0.5 rounded-md bg-[#090d16] p-0.5 border border-slate-800 text-[11px]">
            <button
              type="button"
              disabled={!hasMidasPropertyRebar && hasMidasMemberRebar}
              onClick={() => {
                onChangeMidasRebarSortMode?.('property');
                setGroupBySection(true);
              }}
              className={`px-2 py-1 rounded transition-colors disabled:opacity-40 ${
                midasRebarSortMode === 'property'
                  ? 'bg-sky-500/20 text-sky-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sorted by Property
            </button>
            <button
              type="button"
              disabled={!hasMidasMemberRebar && hasMidasPropertyRebar}
              onClick={() => {
                onChangeMidasRebarSortMode?.('member');
                setGroupBySection(false);
              }}
              className={`px-2 py-1 rounded transition-colors disabled:opacity-40 ${
                midasRebarSortMode === 'member'
                  ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sorted by Member
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={activeRowsCount === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-500/15 border border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>匯出 {activeKind === 'beam' ? '梁表' : '柱表'} CSV</span>
          </button>
        </div>
      </div>

      {/* Filter & KPI Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGroupBySection((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors ${
              groupBySection
                ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200'
                : 'bg-[#090d16] border-slate-700 text-slate-300 hover:border-slate-500'
            }`}
            title="依斷面名稱彙整可 1:1 對照 MIDAS Gen Sorted by Property 報表；關閉則展開逐筆構件對照 Sorted by Member"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{groupBySection ? '已依斷面彙整' : '展開逐支構件'}</span>
          </button>

          <select
            value={storyFilter}
            onChange={(e) => setStoryFilter(e.target.value)}
            className="px-2 py-1 rounded bg-[#090d16] border border-slate-700 text-slate-200 text-[11px] focus:outline-none focus:border-sky-500"
          >
            <option value="ALL">全部樓層</option>
            {storiesTopDown.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | CompareStatus)}
            className="px-2 py-1 rounded bg-[#090d16] border border-slate-700 text-slate-200 text-[11px] focus:outline-none focus:border-sky-500"
          >
            <option value="ALL">全部比對狀態 ({stats.total})</option>
            <option value="exact">完全一致 ({stats.exact})</option>
            <option value="rounded">間距歸整 ({stats.rounded})</option>
            <option value="diff">有差異 ({stats.diff})</option>
            {stats.missing > 0 && <option value="missing">無 MGN 資料 ({stats.missing})</option>}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋斷面 / 構件 / MemberID / 號數..."
              className="pl-7 pr-2.5 py-1 w-56 rounded bg-[#090d16] border border-slate-700 text-slate-200 text-[11px] placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-400">
          <span>
            顯示 <strong className="text-slate-100">{activeRowsCount}</strong> / {stats.total} 筆
          </span>
          <span className="text-emerald-400">一致 {stats.exact}</span>
          {stats.rounded > 0 && <span className="text-amber-300">歸整 {stats.rounded}</span>}
          {stats.diff > 0 && <span className="text-rose-400">差異 {stats.diff}</span>}
        </div>
      </div>

      {/* Main Scrollable Comparison Table */}
      <div className="rounded-md border border-slate-800 bg-[#090d16] overflow-x-auto max-h-[640px] overflow-y-auto">
        {activeKind === 'beam' ? (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[#0f172a] border-b border-slate-700 text-[11px] text-slate-300">
              <tr>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                  {groupBySection ? '斷面 / 樓層分佈' : '樓層 / 構件 / 斷面'}
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  尺寸 (cm)
                  <div className="text-[10px] font-normal text-slate-500">保護層 T/B/S</div>
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  I 端 (MGN 原值)
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  M 端 (MGN 原值)
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  J 端 (MGN 原值)
                </th>
                <th className="py-2.5 px-2 font-semibold whitespace-nowrap">腹筋</th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  本系統輸出對照 (PostCAD)
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap text-center">
                  比對
                </th>
                <th className="py-2.5 px-2 font-semibold whitespace-nowrap text-center">
                  詳圖
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visibleBeamRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 text-xs">
                    查無符合條件的梁配筋資料
                  </td>
                </tr>
              ) : (
                visibleBeamRows.map((row) => {
                  const m = row.midas;
                  const p = row.postcad;
                  const sideBar =
                    m?.iSection.sideBar || m?.mSection.sideBar || m?.jSection.sideBar;
                  return (
                    <tr
                      key={row.key}
                      className="hover:bg-slate-800/40 transition-colors align-top"
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-100">
                          {groupBySection
                            ? row.sectionLabel
                            : formatStoryMemberLabel(
                                row.representativeFrame.story,
                                row.representativeFrame.label
                              )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {groupBySection
                            ? `${row.storiesLabel} · ${row.memberIdText}`
                            : `${row.sectionLabel} · ${row.memberIdText}`}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        <div className="text-slate-200 font-semibold">
                          {row.b}×{row.h}
                        </div>
                        {m && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {m.coverTopCm}/{m.coverBottomCm}/{m.coverSideCm}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {renderMidasBeamSecCell(m?.iSection)}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {renderMidasBeamSecCell(m?.mSection)}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {renderMidasBeamSecCell(m?.jSection)}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {sideBar && sideBar.number > 0
                          ? `${sideBar.number}-${sideBar.rebarName}`
                          : '—'}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        {p ? (
                          <div className="space-y-0.5 leading-tight">
                            <div>
                              <span className="text-slate-500 mr-1">I</span>
                              <span className="text-slate-200">
                                上{formatBeamZoneText(p.zones.left.topCount, p.zones.left.topBar.metricName, p.zones.left.topLayers, p.zones.left.topBar2?.metricName)} · 下{formatBeamZoneText(p.zones.left.botCount, p.zones.left.botBar.metricName, p.zones.left.botLayers, p.zones.left.botBar2?.metricName)}
                              </span>
                              <span className="text-amber-300/90 ml-1.5">
                                {p.stirrupLegsLeft ?? p.stirrupLegs}-{p.stirrupBar.metricName}@{p.stirrupSpacingLeftCm ?? p.stirrupSpacingEndCm}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 mr-1">M</span>
                              <span className="text-slate-200">
                                上{formatBeamZoneText(p.zones.mid.topCount, p.zones.mid.topBar.metricName, p.zones.mid.topLayers, p.zones.mid.topBar2?.metricName)} · 下{formatBeamZoneText(p.zones.mid.botCount, p.zones.mid.botBar.metricName, p.zones.mid.botLayers, p.zones.mid.botBar2?.metricName)}
                              </span>
                              <span className="text-amber-300/90 ml-1.5">
                                {p.stirrupLegsMid ?? p.stirrupLegs}-{p.stirrupBar.metricName}@{p.stirrupSpacingMidCm}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 mr-1">J</span>
                              <span className="text-slate-200">
                                上{formatBeamZoneText(p.zones.right.topCount, p.zones.right.topBar.metricName, p.zones.right.topLayers, p.zones.right.topBar2?.metricName)} · 下{formatBeamZoneText(p.zones.right.botCount, p.zones.right.botBar.metricName, p.zones.right.botLayers, p.zones.right.botBar2?.metricName)}
                              </span>
                              <span className="text-amber-300/90 ml-1.5">
                                {p.stirrupLegsRight ?? p.stirrupLegs}-{p.stirrupBar.metricName}@{p.stirrupSpacingRightCm ?? p.stirrupSpacingEndCm}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        {renderStatusBadge(row.status, row.diffNote)}
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectFrame(row.representativeFrame)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-sky-500/20 border border-slate-700 hover:border-sky-500/50 text-slate-300 hover:text-sky-200 text-[11px] transition-colors"
                          title="跳轉至該構件 CAD 配筋詳圖"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>檢視</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[#0f172a] border-b border-slate-700 text-[11px] text-slate-300">
              <tr>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                  {groupBySection ? '斷面 / 樓層分佈' : '樓層 / 構件 / 斷面'}
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  尺寸 (cm)
                  <div className="text-[10px] font-normal text-slate-500">保護層</div>
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  MGN 主筋明細
                  <div className="text-[10px] font-normal text-slate-500">角 / 強軸 / 弱軸</div>
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  MGN 總主筋
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  MGN 端部箍筋 (圍束區)
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  MGN 中央箍筋 (非圍束)
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">
                  本系統輸出對照 (PostCAD)
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap text-center">
                  比對
                </th>
                <th className="py-2.5 px-2 font-semibold whitespace-nowrap text-center">
                  詳圖
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visibleColumnRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 text-xs">
                    查無符合條件的柱配筋資料
                  </td>
                </tr>
              ) : (
                visibleColumnRows.map((row) => {
                  const m = row.midas;
                  const p = row.postcad;
                  const midSt = p ? getColumnMidZoneStirrup(p) : null;
                  const midasTotal = m
                    ? (m.cornerBar?.number || 0) +
                      (m.midMajorAxisBar?.number || 0) +
                      (m.midMinorAxisBar?.number || 0)
                    : 0;
                  const reqAs = m
                    ? (m.reqCornerAsCm2 || 0) +
                      (m.reqMajorAxisAsCm2 || 0) +
                      (m.reqMinorAxisAsCm2 || 0)
                    : 0;
                  const loCm = m ? Math.max(m.lcrEndICm || 0, m.lcrEndJCm || 0) : 0;

                  return (
                    <tr
                      key={row.key}
                      className="hover:bg-slate-800/40 transition-colors align-top"
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-100">
                          {groupBySection
                            ? row.sectionLabel
                            : formatStoryMemberLabel(
                                row.representativeFrame.story,
                                row.representativeFrame.label
                              )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {groupBySection
                            ? `${row.storiesLabel} · ${row.memberIdText}`
                            : `${row.sectionLabel} · ${row.memberIdText}`}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        <div className="text-slate-200 font-semibold">
                          {row.b}×{row.h}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          X({row.localAxisX})/Y({row.localAxisY}) · β={Number(row.betaAngleDeg.toFixed(1))}°{m ? ` · c=${m.coverCm}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        {m ? (
                          <div className="space-y-0.5 leading-tight">
                            <div>
                              <span className="text-slate-500 mr-1">角</span>
                              <span className="text-sky-300">
                                {m.cornerBar.number}-{m.cornerBar.rebarName}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 mr-1">強</span>
                              <span className="text-slate-200">
                                {m.midMajorAxisBar.number > 0
                                  ? `${m.midMajorAxisBar.number}-${m.midMajorAxisBar.rebarName}`
                                  : '0'}
                              </span>
                              <span className="text-slate-500 mx-1.5">弱</span>
                              <span className="text-slate-200">
                                {m.midMinorAxisBar.number > 0
                                  ? `${m.midMinorAxisBar.number}-${m.midMinorAxisBar.rebarName}`
                                  : '0'}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        {m ? (
                          <div>
                            <div className="text-emerald-300 font-semibold">
                              {midasTotal}-{m.cornerBar.rebarName}
                            </div>
                            {reqAs > 0 && (
                              <div className="text-[10px] text-slate-500">
                                As_req {reqAs.toFixed(1)} cm²
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        {m ? (
                          <div className="space-y-0.5 leading-tight">
                            <div>
                              <span className="text-slate-500 mr-1">主</span>
                              <span className="text-amber-300">
                                {formatMidasStirrup(m.majorStirrup)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 mr-1">次</span>
                              <span className="text-amber-200/80">
                                {formatMidasStirrup(m.minorStirrup)}
                              </span>
                            </div>
                            {loCm > 0 && (
                              <div className="text-[10px] text-slate-500">
                                lo={loCm.toFixed(0)}cm
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        {m ? (
                          <div className="space-y-0.5 leading-tight">
                            <div>
                              <span className="text-slate-500 mr-1">主</span>
                              <span className="text-cyan-300">
                                {formatMidasStirrup(m.majorStirrupMid)}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 mr-1">次</span>
                              <span className="text-cyan-200/80">
                                {formatMidasStirrup(m.minorStirrupMid)}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                        {p ? (
                          <div className="space-y-0.5 leading-tight">
                            <div className="text-slate-200 font-semibold">
                              {p.totalBars}-{p.mainBar.metricName}{' '}
                              <span className="text-slate-400 font-normal">
                                ({p.nx}×{p.ny}, ρ={(p.rhoG * 100).toFixed(2)}%)
                              </span>
                            </div>
                            <div className="text-amber-300/90">
                              端 {p.stirrupBar.metricName}@{p.stirrupSpacingEndCm} ({p.legsX}×{p.legsY}肢 · lo={p.loCm})
                            </div>
                            {midSt && (
                              <div className="text-cyan-300/90">
                                中 {midSt.stirrupBar.metricName}@{midSt.spacingCm} ({midSt.legsX}×{midSt.legsY}肢)
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                        {renderStatusBadge(row.status, row.diffNote)}
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectFrame(row.representativeFrame)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-sky-500/20 border border-slate-700 hover:border-sky-500/50 text-slate-300 hover:text-sky-200 text-[11px] transition-colors"
                          title="跳轉至柱斷面表"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>檢視</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <span>
          說明：上表直接解析自 `.mgn` DesignDB（{midasRebarSortMode === 'property' ? 'RcDesignBeamSectTable / RcDesignColumnSectTable' : 'RcDesignBeamTable / RcDesignColumnTable'}），並與本系統套用施工間距歸整後之輸出逐項比對。
        </span>
        <span>點擊任一列「檢視」可直接跳轉至對應配筋詳圖</span>
      </div>
    </div>
  );
};
