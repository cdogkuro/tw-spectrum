import React from 'react';
import { BookOpen, ShieldAlert, Layers, Truck } from 'lucide-react';
import { HOWARD_SOIL_TABLE, PIPE_LINING_OPTIONS, SOIL_COMPACTION_LABELS } from '../data/pipeCatalog';

interface Props {
  onSelectSoilEPrime?: (ePrimeMpa: number) => void;
}

export const PipeTheoryGuideView: React.FC<Props> = ({ onSelectSoilEPrime }) => {
  return (
    <div className="space-y-4">
      {/* 標題簡介 */}
      <div className="p-4 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c]">
        <div className="flex items-center gap-2 mb-2">
          <BookOpen className="w-4 h-4 text-blue-600 dark:text-sky-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            明挖埋地鋼管雙工況設計理論與規範依據（AWWA M11 / AASHTO LRFD）
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          埋地鋼管屬典型<strong>柔性管（Flexible Pipe）</strong>，外載重主要由「管壁環向剛度」與「管側回填土被動土壓力反力」共同抵抗。
          本模組同步整合<strong>工況一（施工回填夯實階段）</strong>與<strong>工況二（完工通車車輛經過階段）</strong>，依據 AWWA M11（Steel Pipe—A Guide for Design and Installation）與 AASHTO LRFD 規範執行修正愛荷華變形檢核、管壁環向壓應力檢核、AWWA M11 環向挫屈檢核及薄壁隆起（Peaking）評估。
        </p>
      </div>

      {/* 核心公式卡片 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Layers className="w-4 h-4 text-amber-500" />
            1. 修正愛荷華公式（Modified Iowa Formula）
          </div>
          <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0b1018] border border-slate-200 dark:border-[#212c3d] font-mono text-xs text-slate-800 dark:text-slate-200 space-y-1">
            <div>Δx / D = (DL · K · Pd + K · PL) / (8EI / D³ + 0.061 E&apos;)</div>
            <div>I = t³ / 12 ,  S_pipe = 8EI / D³ ,  S_soil = 0.061 E&apos;</div>
          </div>
          <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-disc pl-4">
            <li>
              <strong>關鍵原則</strong>：撓度滯後係數 <code className="font-mono">DL</code> 反映長期土體潛變固結，因此工況一短期夯實取 <code className="font-mono">DL1 = 1.0</code>；工況二長期通車取 <code className="font-mono">DL2 = 1.0 ~ 1.5</code>，且<strong>僅乘於長期覆土靜載重 Pd2，不乘於瞬時車輛活載重 PL2</strong>。
            </li>
            <li>
              墊層係數 <code className="font-mono">K</code> 依管底支承包角介於 0.083（180° 完整包角）至 0.110（點支承），一般工程保守取 <strong>0.10</strong>。
            </li>
          </ul>
        </div>

        <div className="p-4 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-sky-400" />
            2. 管壁環向壓應力與 AWWA M11 環向挫屈檢核
          </div>
          <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0b1018] border border-slate-200 dark:border-[#212c3d] font-mono text-xs text-slate-800 dark:text-slate-200 space-y-1">
            <div>σ = (P_total · D) / (2t) ≤ σy / FSy</div>
            <div>qa = (1 / FSb) · √(32 · Rw · B&apos; · E&apos; · EI / D³) ≥ P_total</div>
            <div>Rw = 1 − 0.33 · (hw / H) ,  B&apos; = 1 / (1 + 4 · e^(−0.213 H))</div>
          </div>
          <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-disc pl-4">
            <li>
              一般設計安全係數採屈服 <code className="font-mono">FSy = 2.0</code>、挫屈 <code className="font-mono">FSb = 2.5</code>。
            </li>
            <li>
              當地下水位高於管頂（<code className="font-mono">hw &gt; 0</code>）時，浮力係數 <code className="font-mono">Rw</code> 隨水位線性折減（最高折減至 0.67），直接降低允許挫屈壓力 <code className="font-mono">qa</code>。
            </li>
          </ul>
        </div>

        <div className="p-4 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Truck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            3. AASHTO LRFD 活載重衝擊與輪距重疊檢核
          </div>
          <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0b1018] border border-slate-200 dark:border-[#212c3d] font-mono text-xs text-slate-800 dark:text-slate-200 space-y-1">
            <div>IM = max(0, 0.33 × (1 − 0.41 H2)) （H2 ≥ 2.44 m 時 IM = 0）</div>
            <div>b_spread = b0 + LLDF·H2 ,  l_spread = l0 + LLDF·H2</div>
            <div>若 b_spread &gt; Sw → b_total = Sw + b_spread , PL2 = 2Pw(1+IM)/(b_total·l_spread)</div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            標準 HS20-44 / HL-93 單重軸 145 kN（單側雙輪組 Pw = 72.5 kN、接地 0.51×0.25 m、輪距 Sw = 1.80 m）。當覆土深度增加使左右輪應力擴散重疊時，系統自動合併寬度並改採雙側總載重 2Pw 計算，避免低估深層重疊應力。
          </p>
        </div>

        <div className="p-4 rounded border border-slate-200 dark:border-[#212c3d] bg-white dark:bg-[#0f141c] space-y-2.5">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
            4. 允許變形率限值與薄壁管 Peaking 施工防範
          </div>
          <div className="space-y-1.5 text-xs">
            {PIPE_LINING_OPTIONS.filter((o) => o.id !== 'custom').map((opt) => (
              <div
                key={opt.id}
                className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0b1018] border border-slate-200/80 dark:border-[#212c3d]"
              >
                <span className="text-slate-700 dark:text-slate-300">{opt.label}</span>
                <span className="font-mono font-bold text-blue-600 dark:text-sky-400">
                  ≤ {opt.allowableDeflectionPct.toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
            <strong>Peaking 檢核（D/t &gt; 120）</strong>：薄壁大口徑鋼管在管側分層夯實過程易受側向擠壓導致管頂向上隆起變形，應設置臨時管內米字撐（Stulling），並將施工階段變形控制在允許限值之 50%~70% 以內。
          </p>
        </div>
      </div>

      {/* 附表：AWWA M11 / Howard E' 參考表 */}
      <div className="border border-slate-200 dark:border-[#212c3d] rounded bg-white dark:bg-[#0f141c] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 dark:bg-[#151c27] border-b border-slate-200 dark:border-[#212c3d]">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
            附表：管側回填土反力模數 E&apos; 參考值（AWWA M11 / Howard，單位：MPa）
          </span>
          {onSelectSoilEPrime && (
            <span className="text-[11px] text-blue-600 dark:text-sky-400">
              點選任一數值可直接套用至左側 E&apos; 參數
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-[#0b1018] border-b border-slate-200 dark:border-[#212c3d] text-slate-600 dark:text-slate-300">
                <th className="text-left py-2 px-3 font-semibold">回填土分類（USCS）</th>
                {SOIL_COMPACTION_LABELS.map((col) => (
                  <th key={col.id} className="text-center py-2 px-3 font-semibold">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
              {HOWARD_SOIL_TABLE.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-[#151c27]/60">
                  <td className="py-2 px-3 text-slate-800 dark:text-slate-200 font-medium">
                    {row.name}{' '}
                    <span className="text-[11px] font-mono text-slate-400">({row.uscs})</span>
                  </td>
                  {SOIL_COMPACTION_LABELS.map((col) => {
                    const val = row.valuesMpa[col.id];
                    const txt = row.rangesLabel[col.id];
                    return (
                      <td key={col.id} className="py-2 px-3 text-center font-mono tabular-nums">
                        {onSelectSoilEPrime ? (
                          <button
                            type="button"
                            onClick={() => onSelectSoilEPrime(val)}
                            className="px-2 py-1 rounded border border-transparent hover:border-blue-400 dark:hover:border-sky-500 hover:bg-blue-50 dark:hover:bg-sky-950/40 text-slate-800 dark:text-slate-100 transition-colors"
                            title={`點選套用 E' = ${val} MPa (${(val * 1000).toLocaleString()} kPa)`}
                          >
                            {txt}
                          </button>
                        ) : (
                          <span>{txt}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0b1018] border-t border-slate-200 dark:border-[#212c3d]">
          單位換算提醒：本系統自動將表中 E&apos;（MPa）乘以 1,000 換算為 kPa 代入 AWWA M11 公式計算。
        </div>
      </div>
    </div>
  );
};
