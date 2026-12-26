import React, { useEffect, useState } from 'react';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  BeamDetailingSettings,
  BeamDetailingZoneRatios,
  DEFAULT_BEAM_DETAILING_SETTINGS,
  DEFAULT_GIRDER_DETAILING_RATIOS,
  DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS,
} from '../utils/twConcreteCode';

interface BeamDetailingSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'girder' | 'secondary';
  settings: BeamDetailingSettings;
  onSave: (next: BeamDetailingSettings, savedTab: 'girder' | 'secondary') => void;
}

type RatioKey = keyof BeamDetailingZoneRatios;
type RatioStringMap = Record<RatioKey, string>;

const fmt3 = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : '0.000');

function ratiosToStrings(r: BeamDetailingZoneRatios): RatioStringMap {
  return {
    topOuterRatio: fmt3(r.topOuterRatio),
    topInnerRatio: fmt3(r.topInnerRatio),
    botOuterRatio: fmt3(r.botOuterRatio),
    botInnerRatio: fmt3(r.botInnerRatio),
    stirrupEndRatio: fmt3(r.stirrupEndRatio),
    stirrupMidRatio: fmt3(r.stirrupMidRatio),
  };
}

function clampRatio(key: RatioKey, val: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  if (key === 'topOuterRatio' || key === 'topInnerRatio') {
    return Number(Math.max(0.1, Math.min(0.46, val)).toFixed(3));
  }
  if (key === 'botOuterRatio' || key === 'botInnerRatio') {
    return Number(Math.max(0.05, Math.min(0.45, val)).toFixed(3));
  }
  if (key === 'stirrupEndRatio') {
    return Number(Math.max(0.05, Math.min(0.45, val)).toFixed(3));
  }
  return Number(Math.max(0.1, Math.min(0.9, val)).toFixed(3));
}

export const BeamDetailingSettingsModal: React.FC<BeamDetailingSettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'girder',
  settings,
  onSave,
}) => {
  const [activeTab, setActiveTab] = useState<'girder' | 'secondary'>(initialTab);
  const [draft, setDraft] = useState<BeamDetailingSettings>(() => ({
    girder: { ...DEFAULT_GIRDER_DETAILING_RATIOS, ...settings.girder },
    secondary: { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS, ...settings.secondary },
  }));
  const [textDraft, setTextDraft] = useState<Record<'girder' | 'secondary', RatioStringMap>>(() => ({
    girder: ratiosToStrings({ ...DEFAULT_GIRDER_DETAILING_RATIOS, ...settings.girder }),
    secondary: ratiosToStrings({ ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS, ...settings.secondary }),
  }));

  useEffect(() => {
    if (isOpen) {
      const g = { ...DEFAULT_GIRDER_DETAILING_RATIOS, ...settings.girder };
      const s = { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS, ...settings.secondary };
      setActiveTab(initialTab);
      setDraft({ girder: g, secondary: s });
      setTextDraft({ girder: ratiosToStrings(g), secondary: ratiosToStrings(s) });
    }
  }, [isOpen, initialTab, settings]);

  if (!isOpen) return null;

  const cur = draft[activeTab];
  const curText = textDraft[activeTab];
  const isSecondary = activeTab === 'secondary';

  // Smooth string-buffered input: never fights the user mid-keystroke; live-updates preview when valid
  const handleInputChange = (key: RatioKey, rawValue: string) => {
    setTextDraft((prev) => ({
      ...prev,
      [activeTab]: { ...prev[activeTab], [key]: rawValue },
    }));

    const parsed = parseFloat(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    setDraft((prev) => {
      const nextCur: BeamDetailingZoneRatios = { ...prev[activeTab] };
      if (key === 'stirrupEndRatio') {
        if (parsed >= 0.05 && parsed <= 0.45) {
          nextCur.stirrupEndRatio = Number(parsed.toFixed(3));
          nextCur.stirrupMidRatio = Number(Math.max(0.1, 1 - 2 * nextCur.stirrupEndRatio).toFixed(3));
          setTextDraft((tp) => ({
            ...tp,
            [activeTab]: { ...tp[activeTab], [key]: rawValue, stirrupMidRatio: fmt3(nextCur.stirrupMidRatio) },
          }));
        }
      } else if (key === 'stirrupMidRatio') {
        if (parsed >= 0.1 && parsed <= 0.9) {
          nextCur.stirrupMidRatio = Number(parsed.toFixed(3));
          nextCur.stirrupEndRatio = Number(((1 - nextCur.stirrupMidRatio) / 2).toFixed(3));
          setTextDraft((tp) => ({
            ...tp,
            [activeTab]: { ...tp[activeTab], [key]: rawValue, stirrupEndRatio: fmt3(nextCur.stirrupEndRatio) },
          }));
        }
      } else {
        const hi = key === 'topOuterRatio' || key === 'topInnerRatio' ? 0.46 : 0.45;
        if (parsed >= 0.05 && parsed <= hi) {
          nextCur[key] = Number(parsed.toFixed(3));
        }
      }
      return { ...prev, [activeTab]: nextCur };
    });
  };

  // Normalize & clamp cleanly when leaving an input box
  const handleInputBlur = (key: RatioKey) => {
    const raw = textDraft[activeTab][key];
    const parsed = parseFloat(raw);
    const defaults =
      activeTab === 'secondary'
        ? DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS
        : DEFAULT_GIRDER_DETAILING_RATIOS;

    const nextCur: BeamDetailingZoneRatios = { ...draft[activeTab] };
    if (key === 'stirrupEndRatio') {
      const eVal = clampRatio('stirrupEndRatio', parsed, defaults.stirrupEndRatio);
      nextCur.stirrupEndRatio = eVal;
      nextCur.stirrupMidRatio = Number(Math.max(0.1, 1 - 2 * eVal).toFixed(3));
    } else if (key === 'stirrupMidRatio') {
      const fVal = clampRatio('stirrupMidRatio', parsed, defaults.stirrupMidRatio);
      nextCur.stirrupMidRatio = fVal;
      nextCur.stirrupEndRatio = Number(((1 - fVal) / 2).toFixed(3));
    } else {
      nextCur[key] = clampRatio(key, parsed, defaults[key]);
    }

    setDraft((prev) => ({ ...prev, [activeTab]: nextCur }));
    setTextDraft((prev) => ({ ...prev, [activeTab]: ratiosToStrings(nextCur) }));
  };

  const handleResetActiveTab = () => {
    const resetVal =
      activeTab === 'secondary'
        ? { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS }
        : { ...DEFAULT_GIRDER_DETAILING_RATIOS };
    setDraft((prev) => ({ ...prev, [activeTab]: resetVal }));
    setTextDraft((prev) => ({ ...prev, [activeTab]: ratiosToStrings(resetVal) }));
  };

  const commitAllTextDrafts = (): BeamDetailingSettings => {
    const normalizeTab = (tab: 'girder' | 'secondary'): BeamDetailingZoneRatios => {
      const defaults =
        tab === 'secondary'
          ? DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS
          : DEFAULT_GIRDER_DETAILING_RATIOS;
      const td = textDraft[tab];
      const eVal = clampRatio('stirrupEndRatio', parseFloat(td.stirrupEndRatio), defaults.stirrupEndRatio);
      const fVal = Number(Math.max(0.1, 1 - 2 * eVal).toFixed(3));
      return {
        topOuterRatio: clampRatio('topOuterRatio', parseFloat(td.topOuterRatio), defaults.topOuterRatio),
        topInnerRatio: clampRatio('topInnerRatio', parseFloat(td.topInnerRatio), defaults.topInnerRatio),
        botOuterRatio: clampRatio('botOuterRatio', parseFloat(td.botOuterRatio), defaults.botOuterRatio),
        botInnerRatio: clampRatio('botInnerRatio', parseFloat(td.botInnerRatio), defaults.botInnerRatio),
        stirrupEndRatio: eVal,
        stirrupMidRatio: fVal,
      };
    };
    return {
      girder: { ...DEFAULT_BEAM_DETAILING_SETTINGS.girder, ...normalizeTab('girder') },
      secondary: { ...DEFAULT_BEAM_DETAILING_SETTINGS.secondary, ...normalizeTab('secondary') },
    };
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const finalSettings = commitAllTextDrafts();
    onSave(finalSettings, activeTab);
    onClose();
  };

  const renderDimSegment = (
    x1: number,
    x2: number,
    y: number,
    extDir: 1 | -1,
    extLen: number
  ) => (
    <g stroke="#ffffff" strokeWidth="1.2">
      <line x1={x1} y1={y} x2={x2} y2={y} />
      <line x1={x1} y1={y} x2={x1} y2={y + extDir * extLen} />
      <line x1={x2} y1={y} x2={x2} y2={y + extDir * extLen} />
      <circle cx={x1} cy={y} r={2.6} fill="#ffffff" />
      <circle cx={x2} cy={y} r={2.6} fill="#ffffff" />
    </g>
  );

  // === SCHEMATIC A: 大梁 (Girder supported on Columns with upper/lower zigzag breaks & >=2H confinement) ===
  const renderGirderSchematic = () => {
    const col1L = 32;
    const col1R = 54;
    const col2L = 228;
    const col2R = 250;
    const col3L = 434;
    const col3R = 456;
    const endR = 536;
    const beamTop = 94;
    const beamBot = 148;

    const ln1W = col2L - col1R;
    const ln2W = col3L - col2R;
    const ln3W = endR - col3R;

    const topAEnd = col1R + ln1W * Math.min(0.45, Math.max(0.15, cur.topOuterRatio));
    const topB1L = col2L - ln1W * Math.min(0.45, Math.max(0.15, cur.topInnerRatio));
    const topB1R = col2R + ln2W * Math.min(0.45, Math.max(0.15, cur.topInnerRatio));
    const topB2L = col3L - ln2W * Math.min(0.45, Math.max(0.15, cur.topInnerRatio));
    const topB2R = col3R + ln3W * Math.min(0.55, Math.max(0.25, cur.topInnerRatio));

    const botCEnd = col1R + ln1W * Math.min(0.35, Math.max(0.08, cur.botOuterRatio));
    const botD1L = col2L - ln1W * Math.min(0.35, Math.max(0.1, cur.botInnerRatio));
    const botD2L = col2R + ln2W * Math.min(0.35, Math.max(0.1, cur.botInnerRatio));
    const botD2R = col3L - ln2W * Math.min(0.35, Math.max(0.1, cur.botInnerRatio));

    const stE1 = ln1W * Math.min(0.42, Math.max(0.15, cur.stirrupEndRatio));
    const stE2 = ln2W * Math.min(0.42, Math.max(0.15, cur.stirrupEndRatio));
    const stE3 = ln3W * Math.min(0.55, Math.max(0.25, cur.stirrupEndRatio));

    const stirrupXs: number[] = [];
    const pushTicks = (xa: number, xb: number, step: number) => {
      for (let x = xa + 5; x < xb - 3; x += step) stirrupXs.push(x);
    };
    pushTicks(col1R, col1R + stE1, 6.5);
    pushTicks(col1R + stE1, col2L - stE1, 13);
    pushTicks(col2L - stE1, col2L, 6.5);
    pushTicks(col2R, col2R + stE2, 6.5);
    pushTicks(col2R + stE2, col3L - stE2, 13);
    pushTicks(col3L - stE2, col3L, 6.5);
    pushTicks(col3R, col3R + stE3, 6.5);
    pushTicks(col3R + stE3, endR - 4, 13);

    return (
      <svg viewBox="0 0 560 248" className="w-full h-auto block select-none">
        <rect x="0" y="0" width="560" height="248" fill="#1e5478" />

        {renderDimSegment(col1R, col2L, 26, 1, 20)}
        {renderDimSegment(col2R, col3L, 26, 1, 20)}
        <g stroke="#ffffff" strokeWidth="1.2">
          <line x1={col3R} y1={26} x2={endR} y2={26} />
          <line x1={col3R} y1={26} x2={col3R} y2={46} />
          <line x1={endR} y1={26} x2={endR} y2={46} />
          <circle cx={col3R} cy={26} r={2.6} fill="#ffffff" />
        </g>
        <g fill="#ffffff" fontSize="11.5" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
          <text x={(col1R + col2L) / 2} y="20">Ln1</text>
          <text x={(col2R + col3L) / 2} y="20">Ln2</text>
          <text x={(col3R + endR) / 2} y="20">Ln3</text>
        </g>

        {renderDimSegment(col1R, topAEnd, 46, 1, 16)}
        {renderDimSegment(topB1L, col2L, 46, 1, 16)}
        {renderDimSegment(col2R, topB1R, 46, 1, 16)}
        {renderDimSegment(topB2L, col3L, 46, 1, 16)}
        {renderDimSegment(col3R, topB2R, 46, 1, 16)}

        <g fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, 'Microsoft JhengHei', sans-serif">
          <text x={(col1R + topAEnd) / 2} y="41" textAnchor="middle">
            <tspan fill="#facc15">a</tspan>
            <tspan fill="#ffffff">×Ln1</tspan>
          </text>
          <text x={(topB1L + col2L) / 2} y="62" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln1,Ln2]</tspan>
          </text>
          <text x={(col2R + topB1R) / 2} y="41" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln1,Ln2]</tspan>
          </text>
          <text x={(topB2L + col3L) / 2} y="62" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln2,Ln3]</tspan>
          </text>
          <text x={(col3R + topB2R) / 2} y="41" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln2,Ln3]</tspan>
          </text>
          <text x="142" y="83" textAnchor="middle" fill="#ffffff" fontSize="12">
            梁上層主筋
          </text>
        </g>

        {/* Columns (upper/lower stubs with zigzag break lines) */}
        <g stroke="#ffffff" strokeWidth="1.35" fill="none">
          {[
            [col1L, col1R, true],
            [col2L, col2R, false],
            [col3L, col3R, false],
          ].map(([xl, xr, isExt], idx) => {
            const xL = xl as number;
            const xR = xr as number;
            const mid = (xL + xR) / 2;
            return (
              <g key={idx}>
                <line x1={xL} y1="74" x2={xL} y2={beamTop} />
                <line x1={xR} y1="74" x2={xR} y2={beamTop} />
                <path d={`M ${xL - 6} 74 L ${mid - 5} 74 L ${mid - 2} 70 L ${mid + 2} 78 L ${mid + 5} 74 L ${xR + 6} 74`} />
                <line x1={xL} y1={beamBot} x2={xL} y2="170" />
                <line x1={xR} y1={beamBot} x2={xR} y2="170" />
                <path d={`M ${xL - 6} 170 L ${mid - 5} 170 L ${mid - 2} 166 L ${mid + 2} 174 L ${mid + 5} 170 L ${xR + 6} 170`} />
                {isExt && <line x1={xL} y1={beamTop} x2={xL} y2={beamBot} />}
              </g>
            );
          })}
          <line x1={col1R} y1={beamTop} x2={col2L} y2={beamTop} />
          <line x1={col2R} y1={beamTop} x2={col3L} y2={beamTop} />
          <line x1={col3R} y1={beamTop} x2={endR} y2={beamTop} />
          <line x1={col1R} y1={beamBot} x2={col2L} y2={beamBot} />
          <line x1={col2R} y1={beamBot} x2={col3L} y2={beamBot} />
          <line x1={col3R} y1={beamBot} x2={endR} y2={beamBot} />
          <path d={`M ${endR} ${beamTop - 4} L ${endR} 115 L ${endR - 4} 119 L ${endR + 4} 123 L ${endR} 127 L ${endR} ${beamBot + 4}`} />
        </g>

        <g stroke="#38bdf8" strokeWidth="1.2">
          {stirrupXs.map((sx, i) => (
            <line key={i} x1={sx} y1={beamTop + 6} x2={sx} y2={beamBot - 6} />
          ))}
        </g>

        <g stroke="#e2e8f0" strokeWidth="1.5" fill="none">
          <path d={`M ${col1L + 6} ${beamTop + 26} L ${col1L + 6} ${beamTop + 10} Q ${col1L + 6} ${beamTop + 6} ${col1L + 10} ${beamTop + 6} L ${endR} ${beamTop + 6}`} />
          <line x1={col1L + 11} y1={beamTop + 12} x2={topAEnd} y2={beamTop + 12} />
          <line x1={topB1L} y1={beamTop + 12} x2={topB1R} y2={beamTop + 12} />
          <line x1={topB2L} y1={beamTop + 12} x2={topB2R} y2={beamTop + 12} />
          <path d={`M ${col1L + 6} ${beamBot - 24} L ${col1L + 6} ${beamBot - 10} Q ${col1L + 6} ${beamBot - 6} ${col1L + 10} ${beamBot - 6} L ${endR} ${beamBot - 6}`} />
          <line x1={botCEnd} y1={beamBot - 12} x2={botD1L} y2={beamBot - 12} />
          <line x1={botD2L} y1={beamBot - 12} x2={botD2R} y2={beamBot - 12} />
          <line x1={col3R + 34} y1={beamBot - 12} x2={endR} y2={beamBot - 12} />
        </g>

        {renderDimSegment(col1R, botCEnd, 190, -1, 12)}
        {renderDimSegment(botD1L, col2L, 190, -1, 12)}
        {renderDimSegment(col2R, botD2L, 190, -1, 12)}
        {renderDimSegment(botD2R, col3L, 190, -1, 12)}
        {renderDimSegment(col3R, col3R + 34, 190, -1, 12)}

        <g fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, 'Microsoft JhengHei', sans-serif" textAnchor="middle">
          <text x={(col1R + botCEnd) / 2} y="182">
            <tspan fill="#facc15">c</tspan>
            <tspan fill="#ffffff">×Ln1</tspan>
          </text>
          <text x="136" y="183" fill="#ffffff" fontSize="11.5">梁下層主筋</text>
          <text x={(botD1L + col2L) / 2} y="182">
            <tspan fill="#facc15">d</tspan>
            <tspan fill="#ffffff">×Ln1</tspan>
          </text>
          <text x={(col2R + botD2L) / 2} y="182">
            <tspan fill="#facc15">d</tspan>
            <tspan fill="#ffffff">×Ln2</tspan>
          </text>
          <text x={(botD2R + col3L) / 2} y="182">
            <tspan fill="#facc15">d</tspan>
            <tspan fill="#ffffff">×Ln2</tspan>
          </text>
          <text x={col3R + 17} y="182" fill="#ffffff">2H</text>
        </g>

        <text x="26" y="213" fill="#ffffff" fontSize="11" fontWeight="700" fontFamily="'Microsoft JhengHei', sans-serif" textAnchor="middle">
          肋筋
        </text>
        {renderDimSegment(col1R, col1R + stE1, 218, -1, 8)}
        {renderDimSegment(col1R + stE1, col2L - stE1, 218, -1, 8)}
        {renderDimSegment(col2L - stE1, col2L, 218, -1, 8)}
        {renderDimSegment(col2R, col2R + stE2, 218, -1, 8)}
        {renderDimSegment(col2R + stE2, col3L - stE2, 218, -1, 8)}
        {renderDimSegment(col3L - stE2, col3L, 218, -1, 8)}
        {renderDimSegment(col3R, col3R + stE3, 218, -1, 8)}
        <line x1={col3R + stE3} y1="218" x2={endR} y2="218" stroke="#ffffff" strokeWidth="1.2" />

        <g fontSize="9.8" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
          <text x={col1R + stE1 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln1≥2H</tspan></text>
          <text x={(col1R + col2L) / 2} y="211"><tspan fill="#facc15">f</tspan><tspan fill="#ffffff">×Ln1</tspan></text>
          <text x={col2L - stE1 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln1≥2H</tspan></text>
          <text x={col2R + stE2 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln2≥2H</tspan></text>
          <text x={(col2R + col3L) / 2} y="211"><tspan fill="#facc15">f</tspan><tspan fill="#ffffff">×Ln2</tspan></text>
          <text x={col3L - stE2 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln2≥2H</tspan></text>
          <text x={col3R + stE3 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln3≥2H</tspan></text>
        </g>

        {renderDimSegment(col1R, col2L, 236, -1, 8)}
        {renderDimSegment(col2R, col3L, 236, -1, 8)}
        <g stroke="#ffffff" strokeWidth="1.2">
          <line x1={col3R} y1={236} x2={endR} y2={236} />
          <circle cx={col3R} cy={236} r={2.6} fill="#ffffff" />
        </g>
        <g fill="#ffffff" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
          <text x={(col1R + col2L) / 2} y="232">Ln1</text>
          <text x={(col2R + col3L) / 2} y="232">Ln2</text>
          <text x={(col3R + endR) / 2} y="232">Ln3</text>
        </g>
      </svg>
    );
  };

  // === SCHEMATIC B: 小梁 (Secondary Beam supported on Girders: flush top, hanging flat-bottom girder pockets, NO >=2H) ===
  const renderSecondaryBeamSchematic = () => {
    const g1L = 22;
    const g1R = 52;
    const g2L = 266;
    const g2R = 294;
    const g3L = 528;
    const endR = 540;
    const beamTop = 94;
    const beamBot = 144;
    const girderBot = 158;

    const ln1W = g2L - g1R;
    const ln2W = g3L - g2R;

    const topAEnd = g1R + ln1W * Math.min(0.45, Math.max(0.15, cur.topOuterRatio));
    const topB1L = g2L - ln1W * Math.min(0.45, Math.max(0.15, cur.topInnerRatio));
    const topB1R = g2R + ln2W * Math.min(0.45, Math.max(0.15, cur.topInnerRatio));
    const topB2L = g3L - ln2W * Math.min(0.45, Math.max(0.15, cur.topInnerRatio));

    const botCEnd = g1R + ln1W * Math.min(0.35, Math.max(0.08, cur.botOuterRatio));
    const botD1L = g2L - ln1W * Math.min(0.35, Math.max(0.1, cur.botInnerRatio));
    const botD2L = g2R + ln2W * Math.min(0.35, Math.max(0.1, cur.botInnerRatio));
    const botD2R = g3L - ln2W * Math.min(0.35, Math.max(0.1, cur.botInnerRatio));

    const stE1 = ln1W * Math.min(0.42, Math.max(0.12, cur.stirrupEndRatio));
    const stE2 = ln2W * Math.min(0.42, Math.max(0.12, cur.stirrupEndRatio));

    const stirrupXs: number[] = [];
    const pushTicks = (xa: number, xb: number, step: number) => {
      for (let x = xa + 5; x < xb - 3; x += step) stirrupXs.push(x);
    };
    pushTicks(g1R, g1R + stE1, 6.5);
    pushTicks(g1R + stE1, g2L - stE1, 13.5);
    pushTicks(g2L - stE1, g2L, 6.5);
    pushTicks(g2R, g2R + stE2, 6.5);
    pushTicks(g2R + stE2, g3L - stE2, 13.5);
    pushTicks(g3L - stE2, g3L, 6.5);

    return (
      <svg viewBox="0 0 560 248" className="w-full h-auto block select-none">
        <rect x="0" y="0" width="560" height="248" fill="#1e5478" />

        {/* Top Ln1, Ln2 & Ln3 -> arrow */}
        {renderDimSegment(g1R, g2L, 28, 1, 18)}
        {renderDimSegment(g2R, g3L, 28, 1, 18)}
        <g stroke="#ffffff" strokeWidth="1.2">
          <line x1={g3L} y1={28} x2={endR + 6} y2={28} />
          <path d={`M ${endR + 2} 25 L ${endR + 7} 28 L ${endR + 2} 31`} fill="none" />
        </g>
        <g fill="#ffffff" fontSize="11.5" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
          <text x={(g1R + g2L) / 2} y="21">Ln1</text>
          <text x={(g2R + g3L) / 2} y="21">Ln2</text>
          <text x={g3L + 6} y="21">Ln3</text>
        </g>

        {/* Top Cutoff Dimension Lines: a*Ln1, b*max[Ln1,Ln2], b*max[Ln2,Ln3] */}
        {renderDimSegment(g1R, topAEnd, 46, 1, 16)}
        {renderDimSegment(topB1L, g2L, 46, 1, 16)}
        {renderDimSegment(g2R, topB1R, 46, 1, 16)}
        {renderDimSegment(topB2L, g3L, 46, 1, 16)}

        <g fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, 'Microsoft JhengHei', sans-serif">
          <text x={(g1R + topAEnd) / 2} y="41" textAnchor="middle">
            <tspan fill="#facc15">a</tspan>
            <tspan fill="#ffffff">×Ln1</tspan>
          </text>
          <text x={(topB1L + g2L) / 2} y="62" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln1,Ln2]</tspan>
          </text>
          <text x={(g2R + topB1R) / 2} y="41" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln1,Ln2]</tspan>
          </text>
          <text x={(topB2L + g3L) / 2} y="62" textAnchor="middle">
            <tspan fill="#facc15">b</tspan>
            <tspan fill="#ffffff">×max[Ln2,Ln3]</tspan>
          </text>
          <text x="155" y="83" textAnchor="middle" fill="#ffffff" fontSize="12">
            梁上層主筋
          </text>
        </g>

        {/* Secondary Beam Concrete Outline: Flush Continuous Top + Hanging Rectangular Girder Supports Below */}
        <g stroke="#ffffff" strokeWidth="1.35" fill="none">
          {/* Continuous flat top across supporting girders */}
          <line x1={g1L} y1={beamTop} x2={endR} y2={beamTop} />
          {/* Left exterior supporting girder (hanging flat-bottom pocket) */}
          <path d={`M ${g1L} ${beamTop} L ${g1L} ${girderBot} L ${g1R} ${girderBot} L ${g1R} ${beamBot}`} />
          {/* Span 1 soffit */}
          <line x1={g1R} y1={beamBot} x2={g2L} y2={beamBot} />
          {/* Interior supporting girder (hanging flat-bottom pocket) */}
          <path d={`M ${g2L} ${beamBot} L ${g2L} ${girderBot} L ${g2R} ${girderBot} L ${g2R} ${beamBot}`} />
          {/* Span 2 soffit */}
          <line x1={g2R} y1={beamBot} x2={g3L} y2={beamBot} />
          {/* Right supporting girder continuing into Ln3 with vertical zigzag cut */}
          <path d={`M ${g3L} ${beamBot} L ${g3L} ${girderBot} L ${endR} ${girderBot}`} />
          <path d={`M ${endR} ${beamTop - 4} L ${endR} 118 L ${endR - 4} 122 L ${endR + 4} 126 L ${endR} 130 L ${endR} ${girderBot + 4}`} />
        </g>

        {/* Blue Stirrup Ticks + Center Axis Line */}
        <g stroke="#38bdf8" strokeWidth="1.15">
          {stirrupXs.map((sx, i) => (
            <line key={i} x1={sx} y1={beamTop + 6} x2={sx} y2={beamBot - 6} />
          ))}
          <line x1={g1L + 12} y1={(beamTop + beamBot) / 2} x2={endR - 3} y2={(beamTop + beamBot) / 2} strokeOpacity="0.8" />
          <circle cx={g1L + 12} cy={(beamTop + beamBot) / 2} r={2.6} fill="#38bdf8" stroke="none" />
        </g>

        {/* White Longitudinal Rebars (Top 90° downward hook & staggered Bottom 90° upward hook in exterior support) */}
        <g stroke="#e2e8f0" strokeWidth="1.5" fill="none">
          {/* Top L1 continuous + 90° downward hook in exterior support */}
          <path d={`M ${g1L + 6} ${beamTop + 26} L ${g1L + 6} ${beamTop + 10} Q ${g1L + 6} ${beamTop + 6} ${g1L + 10} ${beamTop + 6} L ${endR} ${beamTop + 6}`} />
          {/* Top L2 cutoffs */}
          <line x1={g1L + 12} y1={beamTop + 11.5} x2={topAEnd} y2={beamTop + 11.5} />
          <line x1={topB1L} y1={beamTop + 11.5} x2={topB1R} y2={beamTop + 11.5} />
          <line x1={topB2L} y1={beamTop + 11.5} x2={endR} y2={beamTop + 11.5} />
          {/* Bottom L1 continuous + staggered 90° upward hook in exterior support */}
          <path d={`M ${g1L + 9} ${beamBot - 24} L ${g1L + 9} ${beamBot - 10} Q ${g1L + 9} ${beamBot - 6} ${g1L + 13} ${beamBot - 6} L ${endR} ${beamBot - 6}`} />
          {/* Bottom L2 midspan segments */}
          <line x1={botCEnd} y1={beamBot - 11.5} x2={botD1L} y2={beamBot - 11.5} />
          <line x1={botD2L} y1={beamBot - 11.5} x2={botD2R} y2={beamBot - 11.5} />
        </g>

        {/* Bottom Bar Cutoff Dimensions: c*Ln1, d*Ln1, d*Ln2, d*Ln2 */}
        {renderDimSegment(g1R, botCEnd, 190, -1, 14)}
        {renderDimSegment(botD1L, g2L, 190, -1, 14)}
        {renderDimSegment(g2R, botD2L, 190, -1, 14)}
        {renderDimSegment(botD2R, g3L, 190, -1, 14)}

        <g fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, 'Microsoft JhengHei', sans-serif" textAnchor="middle">
          <text x={(g1R + botCEnd) / 2} y="182">
            <tspan fill="#facc15">c</tspan>
            <tspan fill="#ffffff">×Ln1</tspan>
          </text>
          <text x="155" y="183" fill="#ffffff" fontSize="11.5">梁下層主筋</text>
          <text x={(botD1L + g2L) / 2} y="182">
            <tspan fill="#facc15">d</tspan>
            <tspan fill="#ffffff">×Ln1</tspan>
          </text>
          <text x={(g2R + botD2L) / 2} y="182">
            <tspan fill="#facc15">d</tspan>
            <tspan fill="#ffffff">×Ln2</tspan>
          </text>
          <text x={(botD2R + g3L) / 2} y="182">
            <tspan fill="#facc15">d</tspan>
            <tspan fill="#ffffff">×Ln2</tspan>
          </text>
        </g>

        {/* Stirrup Zone Dimensions: e*Ln1 | f*Ln1 | e*Ln1 and e*Ln2 | f*Ln2 | e*Ln2 (NO >=2H!) */}
        <text x="24" y="220" fill="#ffffff" fontSize="11" fontWeight="700" fontFamily="'Microsoft JhengHei', sans-serif" textAnchor="middle">
          肋筋
        </text>
        {renderDimSegment(g1R, g1R + stE1, 218, -1, 12)}
        {renderDimSegment(g1R + stE1, g2L - stE1, 218, -1, 12)}
        {renderDimSegment(g2L - stE1, g2L, 218, -1, 12)}
        {renderDimSegment(g2R, g2R + stE2, 218, -1, 12)}
        {renderDimSegment(g2R + stE2, g3L - stE2, 218, -1, 12)}
        {renderDimSegment(g3L - stE2, g3L, 218, -1, 12)}

        <g fontSize="10.2" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
          <text x={g1R + stE1 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln1</tspan></text>
          <text x={(g1R + g2L) / 2} y="211"><tspan fill="#facc15">f</tspan><tspan fill="#ffffff">×Ln1</tspan></text>
          <text x={g2L - stE1 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln1</tspan></text>
          <text x={g2R + stE2 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln2</tspan></text>
          <text x={(g2R + g3L) / 2} y="211"><tspan fill="#facc15">f</tspan><tspan fill="#ffffff">×Ln2</tspan></text>
          <text x={g3L - stE2 / 2} y="211"><tspan fill="#facc15">e</tspan><tspan fill="#ffffff">×Ln2</tspan></text>
        </g>

        {/* Bottom Ln1, Ln2 reference bar */}
        {renderDimSegment(g1R, g2L, 236, -1, 10)}
        {renderDimSegment(g2R, g3L, 236, -1, 10)}
        <g fill="#ffffff" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
          <text x={(g1R + g2L) / 2} y="232">Ln1</text>
          <text x={(g2R + g3L) / 2} y="232">Ln2</text>
        </g>
      </svg>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleConfirm}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] rounded-lg bg-[#161c26] border border-slate-700 shadow-2xl overflow-hidden text-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#1e2634] border-b border-slate-700/80">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              梁主筋截斷點與肋筋配置範圍係數設定
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-700/70"
            title="關閉"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs: 小梁 | 大梁 */}
        <div className="flex items-center justify-between px-4 pt-3 bg-[#161c26]">
          <div className="flex items-center gap-1">
            {(
              [
                ['secondary', '小梁'],
                ['girder', '大梁'],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`px-4 py-1.5 text-xs font-semibold rounded-t-md border-t border-x transition-colors ${
                  activeTab === tabKey
                    ? 'bg-[#1e5478] border-sky-400/60 text-white'
                    : 'bg-[#11161f] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleResetActiveTab}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded bg-slate-800/90 border border-slate-700 text-slate-300 hover:text-amber-300 hover:border-amber-500/50 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>還原{isSecondary ? '小梁' : '大梁'}預設</span>
          </button>
        </div>

        {/* Blueprint Engineering Schematic Diagram (distinct 大梁 vs 小梁 drawings) */}
        <div className="px-4 pb-3">
          <div className="rounded-b-md rounded-tr-md bg-[#1e5478] border border-sky-400/40 p-2 overflow-hidden">
            {isSecondary ? renderSecondaryBeamSchematic() : renderGirderSchematic()}
          </div>
        </div>

        {/* 6 Numeric Ratio Controls (smooth string-buffered editing, clamped on blur/OK) */}
        <div className="px-4 pb-4">
          <div className="rounded-md bg-[#11161f] border border-slate-700/80 p-4 space-y-3 text-xs">
            {/* Group 1: 梁上層主筋截斷點 */}
            <div className="grid grid-cols-[150px_130px_1fr] items-center gap-y-2 gap-x-3">
              <span className="font-semibold text-slate-200 row-span-2 self-start pt-1.5">
                梁上層主筋截斷點
              </span>
              <label htmlFor="ratio-a" className="text-slate-300">
                外側係數(<span className="text-amber-300 font-mono font-bold">a</span>)
              </label>
              <input
                id="ratio-a"
                type="text"
                inputMode="decimal"
                value={curText.topOuterRatio}
                onChange={(e) => handleInputChange('topOuterRatio', e.target.value)}
                onBlur={() => handleInputBlur('topOuterRatio')}
                className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />

              <label htmlFor="ratio-b" className="text-slate-300">
                內側係數(<span className="text-amber-300 font-mono font-bold">b</span>)
              </label>
              <input
                id="ratio-b"
                type="text"
                inputMode="decimal"
                value={curText.topInnerRatio}
                onChange={(e) => handleInputChange('topInnerRatio', e.target.value)}
                onBlur={() => handleInputBlur('topInnerRatio')}
                className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="border-t border-slate-800/90" />

            {/* Group 2: 梁下層主筋截斷點 */}
            <div className="grid grid-cols-[150px_130px_1fr] items-center gap-y-2 gap-x-3">
              <span className="font-semibold text-slate-200 row-span-2 self-start pt-1.5">
                梁下層主筋截斷點
              </span>
              <label htmlFor="ratio-c" className="text-slate-300">
                外側係數(<span className="text-amber-300 font-mono font-bold">c</span>)
              </label>
              <input
                id="ratio-c"
                type="text"
                inputMode="decimal"
                value={curText.botOuterRatio}
                onChange={(e) => handleInputChange('botOuterRatio', e.target.value)}
                onBlur={() => handleInputBlur('botOuterRatio')}
                className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />

              <label htmlFor="ratio-d" className="text-slate-300">
                內側係數(<span className="text-amber-300 font-mono font-bold">d</span>)
              </label>
              <input
                id="ratio-d"
                type="text"
                inputMode="decimal"
                value={curText.botInnerRatio}
                onChange={(e) => handleInputChange('botInnerRatio', e.target.value)}
                onBlur={() => handleInputBlur('botInnerRatio')}
                className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="border-t border-slate-800/90" />

            {/* Group 3: 梁肋筋配置範圍 */}
            <div className="grid grid-cols-[150px_130px_1fr] items-center gap-y-2 gap-x-3">
              <span className="font-semibold text-slate-200 row-span-2 self-start pt-1.5">
                梁肋筋配置範圍
              </span>
              <label htmlFor="ratio-e" className="text-slate-300">
                兩端箍筋(<span className="text-amber-300 font-mono font-bold">e</span>)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ratio-e"
                  type="text"
                  inputMode="decimal"
                  value={curText.stirrupEndRatio}
                  onChange={(e) => handleInputChange('stirrupEndRatio', e.target.value)}
                  onBlur={() => handleInputBlur('stirrupEndRatio')}
                  className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                />
                <span className="text-[11px] text-slate-400 font-mono">
                  {isSecondary
                    ? `(取 ${fmt3(cur.stirrupEndRatio)}×Ln)`
                    : `(取 max(${fmt3(cur.stirrupEndRatio)}Ln, 2H))`}
                </span>
              </div>

              <label htmlFor="ratio-f" className="text-slate-300">
                中間箍筋(<span className="text-amber-300 font-mono font-bold">f</span>)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ratio-f"
                  type="text"
                  inputMode="decimal"
                  value={curText.stirrupMidRatio}
                  onChange={(e) => handleInputChange('stirrupMidRatio', e.target.value)}
                  onBlur={() => handleInputBlur('stirrupMidRatio')}
                  className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                />
                <span className="text-[11px] text-slate-400 font-mono">
                  (自動連動 2e+f=1.000)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer OK / Cancel */}
        <div className="flex items-center justify-end gap-2 px-4 py-2.5 bg-[#1e2634] border-t border-slate-700/80">
          <button
            type="submit"
            className="px-5 py-1.5 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
          >
            OK
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 text-xs font-medium rounded bg-slate-700 text-slate-200 hover:bg-slate-600 transition-colors"
          >
            取消
          </button>
        </div>
      </form>
    </div>
  );
};
