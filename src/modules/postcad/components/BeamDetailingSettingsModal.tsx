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
  onSave: (next: BeamDetailingSettings) => void;
}

const fmt3 = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : '0.000');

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

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setDraft({
        girder: { ...DEFAULT_GIRDER_DETAILING_RATIOS, ...settings.girder },
        secondary: { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS, ...settings.secondary },
      });
    }
  }, [isOpen, initialTab, settings]);

  if (!isOpen) return null;

  const cur = draft[activeTab];

  const updateField = (key: keyof BeamDetailingZoneRatios, rawValue: string) => {
    const parsed = parseFloat(rawValue);
    if (!Number.isFinite(parsed)) return;
    setDraft((prev) => {
      const nextCur: BeamDetailingZoneRatios = { ...prev[activeTab] };
      if (key === 'stirrupEndRatio') {
        const clampedE = Math.max(0.05, Math.min(0.45, parsed));
        nextCur.stirrupEndRatio = Number(clampedE.toFixed(3));
        nextCur.stirrupMidRatio = Number(Math.max(0.1, 1 - 2 * nextCur.stirrupEndRatio).toFixed(3));
      } else if (key === 'stirrupMidRatio') {
        const clampedF = Math.max(0.1, Math.min(0.9, parsed));
        nextCur.stirrupMidRatio = Number(clampedF.toFixed(3));
        nextCur.stirrupEndRatio = Number(((1 - nextCur.stirrupMidRatio) / 2).toFixed(3));
      } else {
        const hi = key === 'topOuterRatio' || key === 'topInnerRatio' ? 0.46 : 0.45;
        nextCur[key] = Number(Math.max(0.05, Math.min(hi, parsed)).toFixed(3));
      }
      return { ...prev, [activeTab]: nextCur };
    });
  };

  const handleResetActiveTab = () => {
    setDraft((prev) => ({
      ...prev,
      [activeTab]:
        activeTab === 'secondary'
          ? { ...DEFAULT_SECONDARY_BEAM_DETAILING_RATIOS }
          : { ...DEFAULT_GIRDER_DETAILING_RATIOS },
    }));
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      girder: { ...DEFAULT_BEAM_DETAILING_SETTINGS.girder, ...draft.girder },
      secondary: { ...DEFAULT_BEAM_DETAILING_SETTINGS.secondary, ...draft.secondary },
    });
    onClose();
  };

  // Interactive Blueprint Schematic Coordinates (matching Taiwan RC / MIDAS DShop diagram)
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

  // Stirrup ticks along beam interior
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
            <span>還原{activeTab === 'girder' ? '大梁' : '小梁'}預設</span>
          </button>
        </div>

        {/* Blueprint Engineering Schematic Diagram */}
        <div className="px-4 pb-3">
          <div className="rounded-b-md rounded-tr-md bg-[#1e5478] border border-sky-400/40 p-2 overflow-hidden">
            <svg viewBox="0 0 560 248" className="w-full h-auto block select-none">
              <rect x="0" y="0" width="560" height="248" fill="#1e5478" />

              {/* Top Ln1, Ln2, Ln3 overall span dimension lines */}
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

              {/* Top Cutoff Dimension Lines: a*Ln1, b*max[Ln1,Ln2], b*max[Ln2,Ln3] */}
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

              {/* Columns (3 supports with zigzag breaks) */}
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
                      {/* Upper stub */}
                      <line x1={xL} y1="74" x2={xL} y2={beamTop} />
                      <line x1={xR} y1="74" x2={xR} y2={beamTop} />
                      <path d={`M ${xL - 6} 74 L ${mid - 5} 74 L ${mid - 2} 70 L ${mid + 2} 78 L ${mid + 5} 74 L ${xR + 6} 74`} />
                      {/* Lower stub */}
                      <line x1={xL} y1={beamBot} x2={xL} y2="170" />
                      <line x1={xR} y1={beamBot} x2={xR} y2="170" />
                      <path d={`M ${xL - 6} 170 L ${mid - 5} 170 L ${mid - 2} 166 L ${mid + 2} 174 L ${mid + 5} 170 L ${xR + 6} 170`} />
                      {isExt && <line x1={xL} y1={beamTop} x2={xL} y2={beamBot} />}
                    </g>
                  );
                })}
                {/* Beam outlines */}
                <line x1={col1R} y1={beamTop} x2={col2L} y2={beamTop} />
                <line x1={col2R} y1={beamTop} x2={col3L} y2={beamTop} />
                <line x1={col3R} y1={beamTop} x2={endR} y2={beamTop} />
                <line x1={col1R} y1={beamBot} x2={col2L} y2={beamBot} />
                <line x1={col2R} y1={beamBot} x2={col3L} y2={beamBot} />
                <line x1={col3R} y1={beamBot} x2={endR} y2={beamBot} />
                {/* Right continuing zigzag break */}
                <path d={`M ${endR} ${beamTop - 4} L ${endR} 115 L ${endR - 4} 119 L ${endR + 4} 123 L ${endR} 127 L ${endR} ${beamBot + 4}`} />
              </g>

              {/* Blue Stirrup Ticks */}
              <g stroke="#38bdf8" strokeWidth="1.2">
                {stirrupXs.map((sx, i) => (
                  <line key={i} x1={sx} y1={beamTop + 6} x2={sx} y2={beamBot - 6} />
                ))}
              </g>

              {/* White Longitudinal Rebars (Top L1/L2 & Bottom L1/L2 with cutoffs) */}
              <g stroke="#e2e8f0" strokeWidth="1.5" fill="none">
                {/* Top L1 continuous + exterior hook */}
                <path d={`M ${col1L + 6} ${beamTop + 26} L ${col1L + 6} ${beamTop + 10} Q ${col1L + 6} ${beamTop + 6} ${col1L + 10} ${beamTop + 6} L ${endR} ${beamTop + 6}`} />
                {/* Top L2 cutoffs */}
                <line x1={col1L + 11} y1={beamTop + 12} x2={topAEnd} y2={beamTop + 12} />
                <line x1={topB1L} y1={beamTop + 12} x2={topB1R} y2={beamTop + 12} />
                <line x1={topB2L} y1={beamTop + 12} x2={topB2R} y2={beamTop + 12} />
                {/* Bottom L1 continuous + exterior hook */}
                <path d={`M ${col1L + 6} ${beamBot - 24} L ${col1L + 6} ${beamBot - 10} Q ${col1L + 6} ${beamBot - 6} ${col1L + 10} ${beamBot - 6} L ${endR} ${beamBot - 6}`} />
                {/* Bottom L2 midspan segments */}
                <line x1={botCEnd} y1={beamBot - 12} x2={botD1L} y2={beamBot - 12} />
                <line x1={botD2L} y1={beamBot - 12} x2={botD2R} y2={beamBot - 12} />
                <line x1={col3R + 34} y1={beamBot - 12} x2={endR} y2={beamBot - 12} />
              </g>

              {/* Bottom Bar Cutoff Dimensions: c*Ln1, d*Ln1, d*Ln2, 2H */}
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
                <text x="136" y="183" fill="#ffffff" fontSize="11.5">
                  梁下層主筋
                </text>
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
                <text x={col3R + 17} y="182" fill="#ffffff">
                  2H
                </text>
              </g>

              {/* Stirrup Zone Dimensions: e*Ln >= 2H, f*Ln */}
              <g fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, 'Microsoft JhengHei', sans-serif">
                <text x="26" y="213" fill="#ffffff" fontSize="11" textAnchor="middle">
                  肋筋
                </text>
              </g>
              {renderDimSegment(col1R, col1R + stE1, 218, -1, 8)}
              {renderDimSegment(col1R + stE1, col2L - stE1, 218, -1, 8)}
              {renderDimSegment(col2L - stE1, col2L, 218, -1, 8)}
              {renderDimSegment(col2R, col2R + stE2, 218, -1, 8)}
              {renderDimSegment(col2R + stE2, col3L - stE2, 218, -1, 8)}
              {renderDimSegment(col3L - stE2, col3L, 218, -1, 8)}
              {renderDimSegment(col3R, col3R + stE3, 218, -1, 8)}
              <line x1={col3R + stE3} y1="218" x2={endR} y2="218" stroke="#ffffff" strokeWidth="1.2" />

              <g fontSize="9.8" fontWeight="700" fontFamily="JetBrains Mono, sans-serif" textAnchor="middle">
                <text x={col1R + stE1 / 2} y="211">
                  <tspan fill="#facc15">e</tspan>
                  <tspan fill="#ffffff">×Ln1≥2H</tspan>
                </text>
                <text x={(col1R + col2L) / 2} y="211">
                  <tspan fill="#facc15">f</tspan>
                  <tspan fill="#ffffff">×Ln1</tspan>
                </text>
                <text x={col2L - stE1 / 2} y="211">
                  <tspan fill="#facc15">e</tspan>
                  <tspan fill="#ffffff">×Ln1≥2H</tspan>
                </text>
                <text x={col2R + stE2 / 2} y="211">
                  <tspan fill="#facc15">e</tspan>
                  <tspan fill="#ffffff">×Ln2≥2H</tspan>
                </text>
                <text x={(col2R + col3L) / 2} y="211">
                  <tspan fill="#facc15">f</tspan>
                  <tspan fill="#ffffff">×Ln2</tspan>
                </text>
                <text x={col3L - stE2 / 2} y="211">
                  <tspan fill="#facc15">e</tspan>
                  <tspan fill="#ffffff">×Ln2≥2H</tspan>
                </text>
                <text x={col3R + stE3 / 2} y="211">
                  <tspan fill="#facc15">e</tspan>
                  <tspan fill="#ffffff">×Ln3≥2H</tspan>
                </text>
              </g>

              {/* Bottom Ln1, Ln2, Ln3 reference bar */}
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
          </div>
        </div>

        {/* 6 Numeric Ratio Controls (Matching Screenshot Layout) */}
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
                type="number"
                step="0.005"
                min="0.100"
                max="0.460"
                value={cur.topOuterRatio}
                onChange={(e) => updateField('topOuterRatio', e.target.value)}
                className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />

              <label htmlFor="ratio-b" className="text-slate-300">
                內側係數(<span className="text-amber-300 font-mono font-bold">b</span>)
              </label>
              <input
                id="ratio-b"
                type="number"
                step="0.005"
                min="0.100"
                max="0.460"
                value={cur.topInnerRatio}
                onChange={(e) => updateField('topInnerRatio', e.target.value)}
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
                type="number"
                step="0.005"
                min="0.050"
                max="0.450"
                value={cur.botOuterRatio}
                onChange={(e) => updateField('botOuterRatio', e.target.value)}
                className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
              />

              <label htmlFor="ratio-d" className="text-slate-300">
                內側係數(<span className="text-amber-300 font-mono font-bold">d</span>)
              </label>
              <input
                id="ratio-d"
                type="number"
                step="0.005"
                min="0.050"
                max="0.450"
                value={cur.botInnerRatio}
                onChange={(e) => updateField('botInnerRatio', e.target.value)}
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
                  type="number"
                  step="0.010"
                  min="0.050"
                  max="0.450"
                  value={cur.stirrupEndRatio}
                  onChange={(e) => updateField('stirrupEndRatio', e.target.value)}
                  className="w-36 bg-[#090d16] border border-slate-600 rounded px-2.5 py-1 text-right font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                />
                <span className="text-[11px] text-slate-400 font-mono">
                  (取 max({fmt3(cur.stirrupEndRatio)}Ln, 2H))
                </span>
              </div>

              <label htmlFor="ratio-f" className="text-slate-300">
                中間箍筋(<span className="text-amber-300 font-mono font-bold">f</span>)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ratio-f"
                  type="number"
                  step="0.010"
                  min="0.100"
                  max="0.900"
                  value={cur.stirrupMidRatio}
                  onChange={(e) => updateField('stirrupMidRatio', e.target.value)}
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
